import { HARNESS_TOOLS } from "../modules/harness/tools.js";
import { scopeForOperation } from "../modules/oauth/scopes.js";

const protocolVersions = ["2024-11-05", "2025-03-26", "2025-06-18"] as const;

/** MCP 工具说明。参数 schema 与 Harness / OpenAPI 共用同一份工具定义。 */
export function mcpDocument(origin: string) {
  return {
    name: "file-manage",
    version: "0.1.0",
    protocolVersions: [...protocolVersions],
    transport: "streamable-http",
    endpoint: `${origin}/mcp`,
    authentication:
      "请求头 Authorization: Bearer <会话令牌或 OAuth 访问令牌>。OAuth 令牌按 scope 裁剪可见工具。",
    instructions: [
      "先用 list_files 浏览目录，再用 download_file 取文件内容。",
      "回收站用 list_trash；误删用 restore_file，purge_file 会彻底删除。",
      "上传用 upload_file（base64），新建目录用 create_folder。",
    ].join("\n"),
    tools: HARNESS_TOOLS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      scope: scopeForOperation(tool.name),
      inputSchema: tool.inputSchema,
    })),
  };
}
