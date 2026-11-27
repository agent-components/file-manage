import type { FastifyInstance } from "fastify";
import { prisma } from "../../infra/prisma.js";
import { getObjectBuffer } from "../../infra/storage.js";
import {
  createFolder,
  listChildren,
  listTrash,
  moveToTrash,
  purgeFile,
  renameFile,
  restoreFile,
  uploadFile,
} from "../../modules/files/file.service.js";
import { FileError } from "../../shared/errors.js";
import {
  CORS_HEADERS,
  openApiError,
  paramsOf,
  queryOf,
  replyWithError,
  requireOpenApiUser,
} from "./helpers.js";

/**
 * 文件的 REST 契约（与 tool-definitions 中的 rest.path 对齐）：
 * - GET    /api/files                 列出目录
 * - GET    /api/files/trash           列出回收站
 * - POST   /api/files/folders         新建目录
 * - POST   /api/files                 上传文件（JSON base64）
 * - GET    /api/files/:id/download    下载文件
 * - PUT    /api/files/:id             重命名
 * - POST   /api/files/:id/trash       移入回收站
 * - POST   /api/files/:id/restore     从回收站恢复
 * - DELETE /api/files/:id             彻底删除
 */

/**
 * 构造 Content-Disposition 头。
 *
 * 文件名允许中文等非 ASCII 字符，而 HTTP 头只接受 latin1，
 * 直接把原始文件名塞进 header 会抛 "Invalid character in header content"。
 *
 * 按 RFC 6266 给出两套文件名：
 * - filename* 用 RFC 5987 的 UTF-8 百分号编码，现代浏览器优先采用；
 * - filename 是 ASCII 回退（中文转写为 _），供老客户端使用。
 */
function contentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(filename);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/** 去掉 data URL 前缀后的纯 base64。 */
function stripBase64(raw: string): string {
  const trimmed = raw.trim();
  const comma = trimmed.indexOf(",");
  if (trimmed.startsWith("data:") && comma >= 0) return trimmed.slice(comma + 1);
  return trimmed;
}

export function registerFileRoutes(app: FastifyInstance) {
  app.get("/api/files", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    try {
      const { path: rawPath } = queryOf(req);
      const list = await listChildren(user.id, rawPath ?? "");
      return reply.headers(CORS_HEADERS).send({ list });
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.get("/api/files/trash", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    try {
      const list = await listTrash(user.id);
      return reply.headers(CORS_HEADERS).send({ list });
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.post("/api/files/folders", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    try {
      const body = (req.body ?? {}) as { path?: unknown; name?: unknown };
      if (typeof body.name !== "string") throw new FileError("目录名不能为空");
      const path = typeof body.path === "string" ? body.path : "";
      const created = await createFolder(user.id, path, body.name);
      return reply.code(201).headers(CORS_HEADERS).send(created);
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.post("/api/files", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    try {
      const body = (req.body ?? {}) as {
        path?: unknown;
        filename?: unknown;
        contentType?: unknown;
        base64?: unknown;
      };
      if (typeof body.filename !== "string" || !body.filename.trim()) {
        throw new FileError("文件名不能为空");
      }
      if (typeof body.base64 !== "string" || !body.base64.trim()) {
        throw new FileError("文件内容不能为空");
      }
      const path = typeof body.path === "string" ? body.path : "";
      const contentType = typeof body.contentType === "string" ? body.contentType : undefined;
      const buffer = Buffer.from(stripBase64(body.base64), "base64");
      const result = await uploadFile(user.id, path, body.filename, buffer, contentType);
      return reply.code(201).headers(CORS_HEADERS).send(result);
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.get("/api/files/:id/download", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    const { id } = paramsOf<{ id: string }>(req);
    try {
      const row = await prisma.file.findFirst({ where: { id, ownerId: user.id } });
      if (!row || !row.storageKey) return openApiError(reply, "文件不存在", 404);

      let buffer: Buffer;
      try {
        buffer = await getObjectBuffer(user.id, row.storageKey);
      } catch (error) {
        // 桶或对象在对象存储里不存在（例如被外部删除），返回 404 而不是 500。
        const code = (error as { name?: string }).name;
        if (code === "NoSuchBucket" || code === "NoSuchKey" || code === "NotFound") {
          return openApiError(reply, "文件不存在", 404);
        }
        throw error;
      }

      return reply
        .headers(CORS_HEADERS)
        .header("Content-Type", row.contentType || "application/octet-stream")
        .header("Content-Disposition", contentDisposition(row.name))
        .header("Content-Length", String(buffer.length))
        .header("Cache-Control", "private, no-store")
        .send(buffer);
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.put("/api/files/:id", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    const { id } = paramsOf<{ id: string }>(req);
    try {
      const body = (req.body ?? {}) as { name?: unknown };
      if (typeof body.name !== "string") throw new FileError("名称不能为空");
      return reply.headers(CORS_HEADERS).send(await renameFile(user.id, id, body.name));
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.post("/api/files/:id/trash", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    const { id } = paramsOf<{ id: string }>(req);
    try {
      return reply.headers(CORS_HEADERS).send(await moveToTrash(user.id, id));
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.post("/api/files/:id/restore", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    const { id } = paramsOf<{ id: string }>(req);
    try {
      return reply.headers(CORS_HEADERS).send(await restoreFile(user.id, id));
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.delete("/api/files/:id", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply);
    if (!user) return reply;

    const { id } = paramsOf<{ id: string }>(req);
    try {
      await purgeFile(user.id, id);
      return reply.headers(CORS_HEADERS).send({ ok: true });
    } catch (error) {
      return replyWithError(reply, error);
    }
  });
}
