import type { FastifyInstance } from "fastify";
import { registerContentRoutes } from "./content.routes.js";
import { registerEmbedRoutes } from "./embed.routes.js";
import { registerFileRoutes } from "./files.routes.js";
import { CORS_HEADERS } from "./helpers.js";

/**
 * REST API：给 MCP / 外部客户端用的稳定契约。
 *
 * Web 应用自身只走 tRPC（/trpc）。
 * 文件工具路径沿用 `/api/files*`（与历史下载 URL 一致）。
 */
export function registerOpenApiRoutes(app: FastifyInstance) {
  registerFileRoutes(app);
  registerContentRoutes(app);
  registerEmbedRoutes(app);

  // ---- 预检 ----
  app.options("/api/files/*", async (_req, reply) => reply.code(204).headers(CORS_HEADERS).send());
  app.options("/api/embed/*", async (_req, reply) => reply.code(204).headers(CORS_HEADERS).send());
}
