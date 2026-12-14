import { TRANSFER_TOKEN_TTL_MINUTES } from "../modules/files/transfer-token.js";
import { scopeForOperation } from "../modules/oauth/scopes.js";
import { REST_TOOLS, toolInputSchema } from "../shared/rest-tools.js";
import {
  TOOL_DEFINITIONS,
  beginUploadTool,
  mcpDownloadDescription,
} from "../shared/tool-definitions.js";

const protocolVersions = ["2024-11-05", "2025-03-26", "2025-06-18"] as const;

/** 写进 MCP instructions，也给 /api/mcp.json 用。 */
export const MCP_USAGE = [
  "先用 list_files 浏览目录。",
  "下载用 download_file。它只返回临时地址和 curl，结果里没有文件内容。",
  `上传用 begin_upload。不要把文件内容放进工具参数。再用返回的 curl 把本地文件以 application/octet-stream PUT 上去，必须带 Content-Length。链接 ${TRANSFER_TOKEN_TTL_MINUTES} 分钟内有效，上传完成后再 list_files。`,
  "新建目录用 create_folder。删除用 delete_file，会同时清理对象存储。",
  "嵌入预览用 create_preview_link。它返回永久地址，不过期，可直接作为 iframe 的 src；打开时不需要再带授权。同一文件反复签发得到同一链接，删除文件后失效。",
].join("\n");

/** MCP 工具说明。字节不进 JSON：上传是 begin_upload，下载只给临时地址。 */
export function mcpDocument(origin: string) {
  return {
    name: "file-manage",
    version: "0.1.0",
    protocolVersions: [...protocolVersions],
    transport: "streamable-http",
    endpoint: `${origin}/mcp`,
    authentication:
      "请求头 Authorization: Bearer <会话令牌或 OAuth 访问令牌>。OAuth 令牌按 scope 裁剪可见工具。",
    root: "可选请求头 X-File-Root。中文目录按路径段百分号编码、斜杠保留，例如 %E5%8C%BB%E5%8A%A1%E7%B3%BB%E7%BB%9F/%E7%99%BB%E5%BD%95%E6%94%B9%E9%80%A0。调用方看到的根目录就是解码后的路径，工具说明和返回结果都不会提到实际前缀。",
    instructions: MCP_USAGE,
    tools: REST_TOOLS.map((tool) => {
      const defined = TOOL_DEFINITIONS.find((item) => item.name === tool.name);
      return tool.name === "upload_file"
        ? {
            name: beginUploadTool.name,
            title: beginUploadTool.title,
            description: beginUploadTool.description,
            scope: scopeForOperation("upload_file"),
            inputSchema: toolInputSchema(beginUploadTool.params),
          }
        : {
            name: tool.name,
            title: defined?.title ?? tool.name,
            description: tool.name === "download_file" ? mcpDownloadDescription : tool.description,
            scope: scopeForOperation(tool.name),
            inputSchema: tool.inputSchema,
          };
    }),
  };
}
