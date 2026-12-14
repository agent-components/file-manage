import type { FastifyInstance, FastifyReply } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { resolveBearerActor } from "../modules/oauth/actor.js";
import { noteOAuthTokenUse } from "../modules/oauth/oauth.service.js";
import { noteApiTokenUse } from "../modules/tokens/token.service.js";
import { createMcpServer } from "./server.js";
import { parseMcpRoot } from "./root.js";
import { publicOrigin } from "../http/docs.routes.js";
import { isAppError } from "../shared/errors.js";

function jsonRpcError(
  reply: FastifyReply,
  status: number,
  message: string,
  wwwAuthenticate?: string
) {
  if (wwwAuthenticate) reply.header("www-authenticate", wwwAuthenticate);
  return reply
    .code(status)
    .header("content-type", "application/json")
    .send({ jsonrpc: "2.0", error: { code: -32000, message }, id: null });
}

/**
 * Streamable HTTP MCP 端点：无状态，每个请求新建 server + transport。
 * 鉴权沿用登录会话：Authorization: Bearer <token>。
 */
export function registerMcpRoutes(app: FastifyInstance) {
  app.post("/mcp", async (req, reply) => {
    const header = req.headers.authorization;
    const actor = await resolveBearerActor(Array.isArray(header) ? header[0] : header);
    if (!actor.ok) {
      return jsonRpcError(
        reply,
        actor.error.status,
        actor.error.message,
        actor.error.wwwAuthenticate
      );
    }
    if (actor.actor.permissions) noteApiTokenUse(actor.actor.token);
    else if (actor.actor.scopes) noteOAuthTokenUse(actor.actor.token);

    let root = "";
    try {
      root = parseMcpRoot(req.headers["x-file-root"]);
    } catch (error) {
      const message = isAppError(error) ? error.message : "文件不存在";
      return jsonRpcError(reply, 400, message);
    }

    const server = createMcpServer({
      user: actor.actor.user,
      baseUrl: publicOrigin(req),
      scopes: actor.actor.scopes,
      permissions: actor.actor.permissions,
      root,
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    reply.hijack();
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (error) {
      app.log.error(error);
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { "content-type": "application/json" });
        reply.raw.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32603, message: "MCP 请求处理失败" },
            id: null,
          })
        );
      } else {
        reply.raw.end();
      }
    } finally {
      await server.close().catch(() => undefined);
    }
  });

  // 无状态 JSON 模式不提供 SSE / 会话删除。
  for (const method of ["get", "delete"] as const) {
    app[method]("/mcp", async (_req, reply) => jsonRpcError(reply, 405, "该 MCP 端点仅支持 POST"));
  }
}
