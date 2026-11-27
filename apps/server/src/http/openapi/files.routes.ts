import type { FastifyInstance } from "fastify";
import { prisma } from "../../infra/prisma.js";
import { getObjectBuffer } from "../../infra/storage.js";
import { listChildren } from "../../modules/files/file.service.js";
import {
  CORS_HEADERS,
  openApiError,
  paramsOf,
  queryOf,
  replyWithError,
  requireOpenApiUser,
} from "./helpers.js";

/**
 * 文件的 REST 契约：
 * - GET  /api/files?path=...      列出目录
 * - GET  /api/files/:id/download 下载文件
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
}
