import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerFileTools, type McpRequestContext } from "./tools.js";

/** 为单次 MCP 请求创建一个无状态服务实例。 */
export function createMcpServer(ctx: McpRequestContext) {
  const scopeNote = ctx.scopes
    ? `当前 OAuth 范围：${ctx.scopes.join(" ") || "（空）"}。只能调用这个范围内的工具。`
    : "当前是登录会话，可以使用全部文件工具。";
  const server = new McpServer(
    { name: "file-manage", version: "0.1.0" },
    {
      capabilities: { tools: {} },
      instructions: [
        "本服务管理当前账号的个人文件。",
        scopeNote,
        "先用 list_files 浏览目录，再用 download_file 取文件内容。",
        "回收站用 list_trash；误删可用 restore_file 恢复，purge_file 会彻底删除。",
        "上传用 upload_file（base64），新建目录用 create_folder。",
      ].join("\n"),
    }
  );

  registerFileTools(server, ctx);
  return server;
}
