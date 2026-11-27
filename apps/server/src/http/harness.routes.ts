import type { FastifyInstance } from "fastify";
import { HARNESS_MENUS } from "../modules/harness/menus.js";
import { CORS_HEADERS } from "./openapi/helpers.js";

/**
 * 宿主拉取的公开元信息：菜单与工具清单。
 * 这些接口不需要登录态。
 */
export function registerHarnessRoutes(app: FastifyInstance) {
  app.get("/api/harness/menus", async (_req, reply) => reply.send({ menus: HARNESS_MENUS }));

  // ---- 预检 ----
  app.options("/api/harness/*", async (_req, reply) =>
    reply.code(204).headers(CORS_HEADERS).send()
  );
}
