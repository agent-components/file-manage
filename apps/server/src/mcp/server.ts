import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MCP_USAGE } from "./document.js";
import { registerFileTools, type McpRequestContext } from "./tools.js";

/** 为单次 MCP 请求创建一个无状态服务实例。 */
export function createMcpServer(ctx: McpRequestContext) {
  const accessNote = ctx.permissions
    ? `当前个人访问令牌权限：${ctx.permissions.join(", ") || "（空）"}。只能调用已授权的工具。`
    : ctx.scopes
      ? `当前 OAuth 范围：${ctx.scopes.join(" ") || "（空）"}。只能调用这个范围内的工具。`
      : "当前是登录会话，可以使用全部文件工具。";
  const server = new McpServer(
    { name: "file-manage", version: "0.1.0" },
    {
      capabilities: { tools: {} },
      instructions: [
        "本服务管理当前账号的个人文件。",
        accessNote,
        MCP_USAGE,
      ].join("\n"),
    }
  );

  registerFileTools(server, ctx);
  return server;
}
