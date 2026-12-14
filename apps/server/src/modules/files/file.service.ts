import { createHash } from "node:crypto";
import { PassThrough, Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  guessContentType,
  joinPath,
  normalizePath,
  type FileDetail,
  type FileListItem,
} from "@file-manage/shared";
import { prisma } from "../../infra/prisma.js";
import { deleteObjects, objectKey, putObject, putObjectStream } from "../../infra/storage.js";
import { FileError } from "../../shared/errors.js";

type FileRow = {
  id: string;
  ownerId: string;
  path: string;
  name: string;
  parentId: string | null;
  kind: "FOLDER" | "FILE";
  size: bigint;
  contentType: string | null;
  storageKey: string | null;
  sha256: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toFileListItem(row: FileRow): FileListItem {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind === "FOLDER" ? "folder" : "file",
    path: row.path,
    parentId: row.parentId,
    size: Number(row.size),
    contentType: row.contentType,
    storageKey: row.storageKey,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toFileDetail(row: FileRow): FileDetail {
  return {
    ...toFileListItem(row),
    ownerId: row.ownerId,
    sha256: row.sha256,
    downloadUrl: row.storageKey ? `/api/files/${row.id}/download` : null,
  };
}

function parentPathOf(path: string): string {
  const separator = path.lastIndexOf("/");
  // 根目录下的文件没有 "/"。lastIndexOf 为 -1 时不能用 slice(0, -1)。
  return separator < 0 ? "" : path.slice(0, separator);
}

/** 列出某个目录下的直接子项。文件夹附带直接子项数量。 */
export async function listChildren(ownerId: string, parentPath: string): Promise<FileListItem[]> {
  const prefix = normalizePath(parentPath);
  const rows = await prisma.file.findMany({
    where: {
      ownerId,
      deletedAt: null,
      path: { startsWith: prefix ? `${prefix}/` : "" },
    },
    orderBy: [{ kind: "desc" }, { name: "asc" }],
  });

  const childCounts = new Map<string, number>();
  for (const row of rows) {
    const parent = parentPathOf(row.path);
    childCounts.set(parent, (childCounts.get(parent) ?? 0) + 1);
  }

  return rows
    .filter((row) => parentPathOf(row.path) === prefix)
    .map((row) => {
      const item = toFileListItem(row);
      if (row.kind === "FOLDER") item.itemCount = childCounts.get(row.path) ?? 0;
      return item;
    });
}

/** 当前用户未删除文件占用的字节数。 */
export async function storageUsage(ownerId: string): Promise<{ bytes: number }> {
  const aggregate = await prisma.file.aggregate({
    where: { ownerId, deletedAt: null, kind: "FILE" },
    _sum: { size: true },
  });
  return { bytes: Number(aggregate._sum.size ?? 0) };
}

/** 创建目录。 */
export async function createFolder(
  ownerId: string,
  parentPath: string,
  name: string
): Promise<FileListItem> {
  const cleanName = name.trim();
  if (!cleanName) throw new FileError("目录名不能为空");
  if (cleanName.includes("/")) throw new FileError("目录名不能包含 /");

  const path = joinPath(parentPath, cleanName);
  const existing = await prisma.file.findUnique({
    where: { ownerId_path: { ownerId, path } },
  });
  if (existing) throw new FileError("同名目录已存在");

  const row = await prisma.file.create({
    data: {
      ownerId,
      path,
      name: cleanName,
      kind: "FOLDER",
      parentId: null,
      updatedAt: new Date(),
    },
  });
  return toFileListItem(row);
}

/** 逐个确保目录链存在（上传目录时自动补建中间目录）。 */
async function ensureFolders(ownerId: string, dirPath: string): Promise<void> {
  const segments = normalizePath(dirPath).split("/").filter(Boolean);
  let acc = "";
  for (const segment of segments) {
    acc = acc ? `${acc}/${segment}` : segment;
    const existing = await prisma.file.findUnique({
      where: { ownerId_path: { ownerId, path: acc } },
    });
    if (!existing) {
      try {
        await prisma.file.create({
          data: {
            ownerId,
            path: acc,
            name: segment,
            kind: "FOLDER",
            parentId: null,
            updatedAt: new Date(),
          },
        });
      } catch (error) {
        // 并发上传同一目录时唯一约束可能冲突，确认目录已存在即可。
        const code = (error as { code?: string }).code;
        if (code !== "P2002") throw error;
      }
      continue;
    }
    if (existing.kind !== "FOLDER") {
      throw new FileError(`路径冲突：${acc} 已存在同名文件`);
    }
    // 历史软删除记录重新上传时清掉标记，避免目录看不见。
    if (existing.deletedAt) {
      await prisma.file.update({
        where: { id: existing.id },
        data: { deletedAt: null, updatedAt: new Date() },
      });
    }
  }
}

export type ResolvedUpload = {
  cleanName: string;
  path: string;
  directory: string;
  needsFolders: boolean;
  contentType: string;
};

/** 解析上传目标。名称可带 /，中间目录由调用方按 needsFolders 补建。 */
export function resolveUploadTarget(
  parentPath: string,
  name: string,
  contentType?: string
): ResolvedUpload {
  const rawName = name.trim().replace(/\\/g, "/");
  if (!rawName) throw new FileError("文件名不能为空");

  const segments = normalizePath(rawName).split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new FileError("文件名不合法");
  }
  const cleanName = segments.pop();
  if (!cleanName) throw new FileError("文件名不能为空");

  const dir = segments.join("/");
  const directory = dir ? joinPath(parentPath, dir) : normalizePath(parentPath);
  return {
    cleanName,
    path: joinPath(directory, cleanName),
    directory,
    needsFolders: Boolean(dir),
    contentType: contentType?.trim() || guessContentType(cleanName),
  };
}

async function persistUploadedFile(
  ownerId: string,
  target: ResolvedUpload,
  size: number,
  sha256: string
): Promise<{ item: FileListItem; action: "create" | "overwrite" }> {
  const key = objectKey(ownerId, target.path);
  const existing = await prisma.file.findUnique({
    where: { ownerId_path: { ownerId, path: target.path } },
  });

  const row = existing
    ? await prisma.file.update({
        where: { id: existing.id },
        data: {
          size,
          contentType: target.contentType,
          storageKey: key,
          sha256,
          deletedAt: null,
          updatedAt: new Date(),
        },
      })
    : await prisma.file.create({
        data: {
          ownerId,
          path: target.path,
          name: target.cleanName,
          kind: "FILE",
          parentId: null,
          size,
          contentType: target.contentType,
          storageKey: key,
          sha256,
          updatedAt: new Date(),
        },
      });

  return {
    item: toFileListItem(row),
    action: existing ? "overwrite" : "create",
  };
}

/** 上传文件；同名时覆盖旧版本。名称可带 /，用于目录上传时自动补建中间目录。 */
export async function uploadFile(
  ownerId: string,
  parentPath: string,
  name: string,
  body: Buffer,
  contentType?: string
): Promise<{ item: FileListItem; action: "create" | "overwrite" }> {
  const target = resolveUploadTarget(parentPath, name, contentType);
  if (target.needsFolders) await ensureFolders(ownerId, target.directory);

  const sha256 = createHash("sha256").update(body).digest("hex");
  const key = objectKey(ownerId, target.path);
  await putObject(ownerId, key, body, target.contentType);
  return persistUploadedFile(ownerId, target, body.byteLength, sha256);
}

/**
 * 流式上传。请求体经一个很小的变换计算 SHA-256，同时转发给对象存储。
 * contentLength 必须与实际字节数一致，对象存储才能按已知长度直传。
 */
export async function uploadFileStream(
  ownerId: string,
  parentPath: string,
  name: string,
  source: Readable,
  contentLength: number,
  contentType?: string
): Promise<{ item: FileListItem; action: "create" | "overwrite" }> {
  if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
    throw new FileError("Content-Length 不合法", 400);
  }

  source.pause();
  const target = resolveUploadTarget(parentPath, name, contentType);
  if (target.needsFolders) await ensureFolders(ownerId, target.directory);

  const hash = createHash("sha256");
  let size = 0;
  const tap = new Transform({
    transform(chunk, _encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > contentLength) {
        callback(new FileError("请求体超过 Content-Length"));
        return;
      }
      hash.update(buf);
      callback(null, buf);
    },
  });
  const body = new PassThrough();
  const key = objectKey(ownerId, target.path);
  let sendError: unknown;
  // 写对象失败时立刻毁掉转发流，避免管道还在等读取方而卡住。
  const sendPromise = putObjectStream(ownerId, key, body, contentLength, target.contentType).catch(
    (error: unknown) => {
      sendError = error;
      body.destroy(error instanceof Error ? error : undefined);
      throw error;
    }
  );

  try {
    await pipeline(source, tap, body);
    if (size !== contentLength) throw new FileError("请求体长度与 Content-Length 不一致");
    await sendPromise;
  } catch (error) {
    body.destroy(error instanceof Error ? error : undefined);
    await sendPromise.catch(() => undefined);
    throw asUploadError(error instanceof FileError ? error : (sendError ?? error));
  }

  return persistUploadedFile(ownerId, target, size, hash.digest("hex"));
}

function asUploadError(error: unknown): unknown {
  if (error instanceof FileError) return error;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ERR_STREAM_PREMATURE_CLOSE" || code === "ECONNRESET" || code === "EPIPE") {
    return new FileError("上传中断", 400);
  }
  return error;
}

/** 重命名文件或目录。 */
export async function renameFile(
  ownerId: string,
  id: string,
  nextName: string
): Promise<FileListItem> {
  const cleanName = nextName.trim();
  if (!cleanName) throw new FileError("名称不能为空");
  if (cleanName.includes("/")) throw new FileError("名称不能包含 /");

  const row = await prisma.file.findFirst({ where: { id, ownerId } });
  if (!row) throw new FileError("文件不存在", 404);
  if (row.kind === "FOLDER") throw new FileError("重命名目录暂未支持");

  const parent = row.path.slice(0, row.path.lastIndexOf("/"));
  const nextPath = joinPath(parent, cleanName);
  if (nextPath === row.path) return toFileListItem(row);

  const conflict = await prisma.file.findUnique({
    where: { ownerId_path: { ownerId, path: nextPath } },
  });
  if (conflict) throw new FileError("同名文件已存在");

  const updated = await prisma.file.update({
    where: { id: row.id },
    data: { name: cleanName, path: nextPath, updatedAt: new Date() },
  });
  return toFileListItem(updated);
}

/** 删除文件或目录，并清理对象存储。 */
export async function deleteFile(ownerId: string, id: string): Promise<void> {
  const row = await prisma.file.findFirst({ where: { id, ownerId } });
  if (!row) throw new FileError("文件不存在", 404);

  await prisma.file.delete({ where: { id: row.id } });
  if (row.storageKey) {
    await deleteObjects(ownerId, [row.storageKey]).catch((error) => {
      console.error("删除对象存储失败", error);
    });
  }
}

/** 批量删除。 */
export async function deleteManyFiles(ownerId: string, ids: string[]): Promise<{ count: number }> {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (uniqueIds.length === 0) return { count: 0 };

  const rows = await prisma.file.findMany({
    where: { ownerId, id: { in: uniqueIds } },
    select: { id: true, storageKey: true },
  });
  if (rows.length === 0) return { count: 0 };

  await prisma.file.deleteMany({ where: { ownerId, id: { in: rows.map((row) => row.id) } } });
  const keys = rows.flatMap((row) => (row.storageKey ? [row.storageKey] : []));
  if (keys.length > 0) {
    await deleteObjects(ownerId, keys).catch((error) => {
      console.error("删除对象存储失败", error);
    });
  }
  return { count: rows.length };
}
