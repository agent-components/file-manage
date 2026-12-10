import type { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "../../infra/prisma.js";
import { uploadFileStream } from "../../modules/files/file.service.js";
import { readGetTransferToken, readPutTransferToken } from "../../modules/files/transfer-token.js";
import { FileError } from "../../shared/errors.js";
import {
  CORS_HEADERS,
  openApiError,
  queryOf,
  replyWithError,
  requireOpenApiUser,
} from "./helpers.js";
import { replyWithStoredObject } from "./object-response.js";

/** 原始字节上传必须带 Content-Length，对象存储才能按已知长度直传。 */
export function readContentLength(header: string | string[] | undefined): number {
  const raw = Array.isArray(header) ? header[0] : header;
  if (raw == null || raw === "") throw new FileError("需要 Content-Length", 411);
  if (!/^\d+$/.test(raw)) throw new FileError("Content-Length 不合法", 400);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new FileError("Content-Length 不合法", 400);
  return value;
}

function asReadable(body: unknown): Readable {
  if (body && typeof (body as Readable).pipe === "function") return body as Readable;
  throw new FileError("请求体不是二进制流", 400);
}

function discard(stream: Readable | undefined) {
  stream?.destroy();
}

function queryValue(req: FastifyRequest, name: string): string {
  const raw = (req.query as Record<string, unknown>)[name];
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0];
  return "";
}

async function sendUploaded(
  reply: FastifyReply,
  ownerId: string,
  parentPath: string,
  filename: string,
  source: Readable,
  contentLength: number,
  contentType?: string
) {
  const result = await uploadFileStream(
    ownerId,
    parentPath,
    filename,
    source,
    contentLength,
    contentType
  );
  return reply.code(201).headers(CORS_HEADERS).send(result);
}

/**
 * 原始字节管道，不把文件读进内存。
 * - PUT + Bearer：OpenAPI 上传。查询参数带 path、filename、contentType。
 * - PUT + token：MCP begin_upload 签发的临时链接。
 * - GET + token：MCP download_file 签发的临时下载。
 */
export function registerContentRoutes(app: FastifyInstance) {
  // 不使用 parseAs，避免 Fastify 按 bodyLimit 把正文收成 Buffer。
  app.addContentTypeParser("application/octet-stream", (_request, payload, done) => {
    done(null, payload);
  });

  app.put("/api/files/content", async (req, reply) => {
    let source: Readable | undefined;
    try {
      source = asReadable(req.body);
      source.pause();
      const token = queryValue(req, "token").trim();
      if (token) {
        const claims = readPutTransferToken(token);
        if (!claims) {
          discard(source);
          return openApiError(reply, "上传链接无效或已过期", 401);
        }
        return await sendUploaded(
          reply,
          claims.ownerId,
          claims.parentPath,
          claims.filename,
          source,
          readContentLength(req.headers["content-length"]),
          claims.contentType
        );
      }

      const user = await requireOpenApiUser(req, reply, "upload_file");
      if (!user) {
        discard(source);
        return reply;
      }
      const filename = queryValue(req, "filename");
      if (!filename.trim()) throw new FileError("文件名不能为空");
      const contentType = queryValue(req, "contentType").trim();
      return await sendUploaded(
        reply,
        user.id,
        queryValue(req, "path"),
        filename,
        source,
        readContentLength(req.headers["content-length"]),
        contentType || undefined
      );
    } catch (error) {
      discard(source);
      return replyWithError(reply, error);
    }
  });

  app.get("/api/files/content", async (req, reply) => {
    const claims = readGetTransferToken(queryOf(req).token ?? "");
    if (!claims) return openApiError(reply, "下载链接无效或已过期", 401);

    try {
      const row = await prisma.file.findFirst({
        where: { id: claims.fileId, ownerId: claims.ownerId },
      });
      if (!row || !row.storageKey || row.kind !== "FILE") {
        return openApiError(reply, "文件不存在", 404);
      }

      try {
        return await replyWithStoredObject(req, reply, {
          ownerId: claims.ownerId,
          storageKey: row.storageKey,
          filename: row.name,
          contentType: row.contentType,
          size: Number(row.size),
          inline: false,
        });
      } catch (error) {
        const code = (error as { name?: string }).name;
        if (code === "NoSuchBucket" || code === "NoSuchKey" || code === "NotFound") {
          return openApiError(reply, "文件不存在", 404);
        }
        throw error;
      }
    } catch (error) {
      return replyWithError(reply, error);
    }
  });
}
