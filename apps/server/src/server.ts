import "dotenv/config";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import type { CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import { config, isTest } from "./config/env.js";
import { registerDocsRoutes } from "./http/docs.routes.js";
import { registerOpenApiRoutes } from "./http/openapi/index.js";
import { registerMcpRoutes } from "./mcp/routes.js";
import { registerOAuthRoutes } from "./modules/oauth/oauth.routes.js";
import { appRouter, createContext } from "./trpc/router.js";

/** 解析前端静态资源目录：显式 WEB_DIST_DIR > 镜像 public > 本地 web/dist。 */
function resolveWebDistDir() {
  const configured = process.env.WEB_DIST_DIR?.trim();
  if (configured) return configured;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(here, "../public"), path.resolve(here, "../../web/dist")];
  return candidates.find((dir) => existsSync(dir)) ?? candidates[0];
}

const webDistDir = resolveWebDistDir();

const API_PREFIXES = ["/trpc", "/api", "/mcp", "/.well-known"];
const OAUTH_API_PATHS = new Set(["/oauth/token", "/oauth/revoke", "/oauth/userinfo"]);

function isApiRequest(url: string) {
  const path = (url.split("?")[0] ?? "").replace(/\/+$/, "") || "/";
  if (API_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return true;
  return OAUTH_API_PATHS.has(path);
}

/** 组装 Fastify 实例：挂载 tRPC、REST 兼容层，以及可选 MCP 端点。 */
export async function buildServer() {
  const app = Fastify({
    logger: !isTest,
    // JSON 与 tRPC 的请求体上限。PUT /api/files/content 使用不缓冲的 parser，不受此限制。
    bodyLimit: config.maxFileSizeMb * 1024 * 1024,
    // 嵌入预览令牌放在路径里，默认 100 字符上限不够
    maxParamLength: 512,
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "Accept",
      "trpc-accept",
      "X-File-Root",
      "mcp-protocol-version",
      "mcp-session-id",
      "last-event-id",
    ],
    exposedHeaders: ["Mcp-Session-Id"],
  });

  await app.register(multipart, {
    limits: { fileSize: config.maxFileSizeMb * 1024 * 1024, files: 10 },
  });

  await app.register(fastifyTRPCPlugin, {
    prefix: "/trpc",
    trpcOptions: {
      router: appRouter,
      createContext: ({ req }: CreateFastifyContextOptions) =>
        createContext({ headers: req.headers }),
      onError({ error, path }: { error: { code: string }; path?: string }) {
        if (error.code === "INTERNAL_SERVER_ERROR") {
          console.error(`tRPC error on ${path ?? "<no-path>"}:`, error);
        }
      },
    },
  });

  await registerOpenApiRoutes(app);
  await registerOAuthRoutes(app);
  await registerDocsRoutes(app);
  await registerMcpRoutes(app);

  // 生产部署由本服务同时提供前端静态文件；SPA 路由回退到 index.html。
  if (existsSync(webDistDir)) {
    await app.register(fastifyStatic, { root: webDistDir });
    app.setNotFoundHandler((req, reply) => {
      const url = req.raw.url ?? "";
      if (isApiRequest(url)) {
        return reply.code(404).send({ error: "Not Found" });
      }
      return reply.sendFile("index.html");
    });
  }

  return app;
}
