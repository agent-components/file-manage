import type { FastifyInstance } from "fastify";
import { registerHarnessRoutes } from "../harness.routes.js";
import { registerEmbedRoutes } from "./embed.routes.js";
import { registerFileRoutes } from "./files.routes.js";
import { CORS_HEADERS } from "./helpers.js";

/**
 * REST 兼容层：Harness Admin 宿主仍按 REST 调用。
 *
 * Web 应用自身只走 tRPC（/trpc），这里的接口是对外的稳定契约。
 * 文件工具路径沿用 `/api/files*`（与历史下载 URL 一致），而非 skill 的 `/api/openapi/*`。
 */
export function registerOpenApiRoutes(app: FastifyInstance) {
  registerHarnessRoutes(app);
  registerFileRoutes(app);
  registerEmbedRoutes(app);

  // ---- 预检 ----
  app.options("/api/files/*", async (_req, reply) => reply.code(204).headers(CORS_HEADERS).send());
  app.options("/api/embed/*", async (_req, reply) => reply.code(204).headers(CORS_HEADERS).send());
  app.options("/api/harness/*", async (_req, reply) =>
    reply.code(204).headers(CORS_HEADERS).send()
  );
}
