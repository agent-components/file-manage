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

      const buffer = await getObjectBuffer(user.id, row.storageKey);
      return reply
        .headers(CORS_HEADERS)
        .header("Content-Type", row.contentType || "application/octet-stream")
        .header("Content-Disposition", `attachment; filename="${row.name}"`)
        .header("Content-Length", String(buffer.length))
        .header("Cache-Control", "private, no-store")
        .send(buffer);
    } catch (error) {
      return replyWithError(reply, error);
    }
  });
}
