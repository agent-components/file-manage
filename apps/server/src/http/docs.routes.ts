import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { config } from "../config/env.js";
import { CORS_HEADERS } from "./openapi/helpers.js";
import { openApiDocument } from "./openapi/document.js";
import { mcpDocument } from "../mcp/document.js";

const LLM_TXT = `# 文件管理

参数和路径以这两份文档为准，这里只说明字节怎么走。

- OpenAPI：GET /api/openapi.json
- MCP：GET /api/mcp.json
- 端点：POST /mcp。可选请求头 X-File-Root 指定操作目录。中文按路径段百分号编码、斜杠保留。
- 认证：Authorization: Bearer <令牌>。登录会话可调用全部接口。OAuth 访问令牌前缀是 fmo_，受 files:read、files:write 约束。
- 授权端点见 GET /.well-known/oauth-authorization-server。浏览器打开 /oauth/authorize 完成授权码 + PKCE（S256）。

上传和下载的文件内容都不进 JSON。

- OpenAPI 上传：PUT /api/files/content?path=&filename= 。Content-Type 为 application/octet-stream，必须带 Content-Length，正文是原始字节。网页上传走同一条接口。
- OpenAPI 下载：GET /api/files/{id}/download ，响应体是文件字节，支持单段 Range。
- MCP 上传：调用 begin_upload，再用返回的 curl 把本地文件 PUT 上去。不要把文件内容放进工具参数。
- MCP 下载：调用 download_file，再用返回的 curl 保存到本地。结果里没有文件内容。
- 嵌入预览：create_preview_link 或 POST /api/files/{id}/preview-link 签发永久链接。打开 /embed/{token} 不需要授权，删除文件后失效。

GET /api/openapi.json、GET /api/mcp.json 和 GET /api/llm.txt 无需登录。
`;

function firstHeader(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(",")[0]?.trim() || "";
}

/** 对外根地址：按反代头 / 请求 Host 推导（与 sealos-sandbox-manage 一致）。 */
export function publicOrigin(req: FastifyRequest): string {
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
