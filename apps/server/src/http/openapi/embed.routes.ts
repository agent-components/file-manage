import type { FastifyInstance } from "fastify";
import { getPreviewKind } from "@file-manage/shared";
import { prisma } from "../../infra/prisma.js";
import { createEmbedToken, verifyEmbedToken } from "../../modules/preview/embed.service.js";
import {
  CORS_HEADERS,
  openApiError,
  paramsOf,
  queryOf,
  replyWithError,
  requireOpenApiUser,
} from "./helpers.js";
import { replyWithStoredObject } from "./object-response.js";

/**
 * 第三方嵌入预览：
 * - POST /api/files/:id/preview-link    登录用户为单个文件签发限时链接
 * - GET  /api/embed/:token              公开元数据（名称、大小、预览类型）
 * - GET  /api/embed/:token/content      公开文件内容，可直接用于 iframe / img / video
 *
 * 令牌无状态、绑定文件与所有者，默认 7 天过期；无需第三方持有登录态。
 */
export function registerEmbedRoutes(app: FastifyInstance) {
  app.post("/api/files/:id/preview-link", async (req, reply) => {
    const user = await requireOpenApiUser(req, reply, "create_preview_link");
    if (!user) return reply;

    try {
      const { id } = paramsOf<{ id: string }>(req);
      const row = await prisma.file.findFirst({
        where: { id, ownerId: user.id, deletedAt: null },
      });
      if (!row) return openApiError(reply, "文件不存在", 404);
      if (row.kind === "FOLDER") return openApiError(reply, "文件夹不支持嵌入预览", 400);

      const { token, expiresAt } = createEmbedToken(row.id, user.id);
      return reply
        .headers(CORS_HEADERS)
        .header("Cache-Control", "no-store")
        .send({ token, expiresAt: expiresAt.toISOString() });
    } catch (error) {
      return replyWithError(reply, error);
    }
  });

  app.get("/api/embed/:token", async (req, reply) => {
    const { token } = paramsOf<{ token: string }>(req);
    const payload = verifyEmbedToken(token);
    if (!payload) return openApiError(reply, "预览链接无效或已过期", 401);

    const row = await prisma.file.findFirst({
      where: { id: payload.fileId, ownerId: payload.ownerId, deletedAt: null },
    });
    if (!row) return openApiError(reply, "文件不存在或已删除", 404);

    return reply
      .headers(CORS_HEADERS)
      .header("Cache-Control", "no-store")
      .send({
        name: row.name,
        size: Number(row.size),
        contentType: row.contentType,
        kind: getPreviewKind(row.name, row.contentType),
        expiresAt: new Date(payload.exp).toISOString(),
      });
  });

  app.get("/api/embed/:token/content", async (req, reply) => {
    const { token } = paramsOf<{ token: string }>(req);
    const { download } = queryOf(req);
    const payload = verifyEmbedToken(token);
    if (!payload) return openApiError(reply, "预览链接无效或已过期", 401);

    const row = await prisma.file.findFirst({
      where: { id: payload.fileId, ownerId: payload.ownerId, deletedAt: null },
    });
    if (!row || !row.storageKey) return openApiError(reply, "文件不存在或已删除", 404);

    try {
      return await replyWithStoredObject(req, reply, {
        ownerId: payload.ownerId,
        storageKey: row.storageKey,
        filename: row.name,
        contentType: row.contentType,
        size: Number(row.size),
        inline: download !== "1",
      });
    } catch (error) {
      const code = (error as { name?: string }).name;
      if (code === "NoSuchBucket" || code === "NoSuchKey" || code === "NotFound") {
        return openApiError(reply, "文件不存在", 404);
      }
      return replyWithError(reply, error);
    }
  });
}
