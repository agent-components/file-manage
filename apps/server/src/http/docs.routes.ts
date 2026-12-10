import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config/env.js";
import { CORS_HEADERS } from "./openapi/helpers.js";
import { openApiDocument } from "./openapi/document.js";
import { mcpDocument } from "../mcp/document.js";

const LLM_TXT = `# 文件管理

本文件只说明去哪里读接口，不展开每个参数。

调用 HTTP 接口前，读取 GET /api/openapi.json。
实际请求路径写在这份文档的 paths 里，例如 GET /api/files。
认证：请求头 Authorization: Bearer <令牌>。
- 控制台登录会话可以调用全部接口。
- OAuth 访问令牌前缀是 fmo_，受 scope 约束：files:read、files:write。
- 授权端点、令牌端点和发现文档见 GET /.well-known/oauth-authorization-server。
- 用户在浏览器打开 /oauth/authorize 完成授权码 + PKCE（S256）同意。

调用 MCP 前，读取 GET /api/mcp.json。
端点是 POST /mcp，认证方式与 HTTP 相同。登录会话能看到全部工具；OAuth 令牌只能看到 scope 允许的工具。

GET /api/openapi.json、GET /api/mcp.json 和 GET /api/llm.txt 都可以直接获取，无需登录。
`;

function firstHeader(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(",")[0]?.trim() || "";
}

/** 对外根地址。优先 APP_BASE_URL，否则用反代传来的浏览器源。 */
export function publicOrigin(req: FastifyRequest): string {
  const configured = config.appBaseUrl.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const proto = firstHeader(req.headers["x-forwarded-proto"]) || req.protocol || "http";
  const host =
    firstHeader(req.headers["x-forwarded-host"]) ||
    firstHeader(req.headers.host) ||
    `localhost:${config.port}`;
  return `${proto}://${host}`;
}

function sendJson(reply: FastifyReply, body: unknown) {
  return reply.headers(CORS_HEADERS).header("cache-control", "public, max-age=60").send(body);
}

/** 公开文档：OpenAPI、MCP 清单和给模型看的入口说明。 */
export function registerDocsRoutes(app: FastifyInstance) {
  app.get("/api/openapi.json", async (req, reply) => {
    return sendJson(reply, openApiDocument(publicOrigin(req)));
  });

  app.get("/api/mcp.json", async (req, reply) => {
    return sendJson(reply, mcpDocument(publicOrigin(req)));
  });

  app.get("/api/llm.txt", async (_req, reply) => {
    return reply
      .headers(CORS_HEADERS)
      .header("cache-control", "public, max-age=60")
      .type("text/plain; charset=utf-8")
      .send(LLM_TXT);
  });
}
