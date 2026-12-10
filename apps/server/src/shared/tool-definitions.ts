import { z } from "zod";
import { TRANSFER_TOKEN_TTL_MINUTES } from "../modules/files/transfer-token.js";

/**
 * 工具元数据的唯一来源：名称、标题、说明、参数 schema 与 REST 映射。
 * MCP 直接消费 zod 参数；OpenAPI / REST 文档用 z.toJSONSchema 转成 JSON Schema。
 * 说明字段只描述用途，不出现参数含义，参数一律由 schema 表达。
 */
export type ToolRest = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
};

const pathParam = z.string().optional().describe("目录路径，空或省略表示根目录");
const fileIdParam = z.string().describe("文件或目录 ID");

export const listFilesTool = {
  name: "list_files",
  title: "列出文件",
  description: "列出指定目录下的直接子项，不含回收站。",
  params: { path: pathParam },
  rest: { method: "GET", path: "/api/files" },
} as const;

export const listTrashTool = {
  name: "list_trash",
  title: "列出回收站",
  description: "列出当前账号回收站中的文件与目录。",
  params: {},
  rest: { method: "GET", path: "/api/files/trash" },
} as const;

/** MCP 下载只给临时地址，避免把文件内容塞进 JSON。OpenAPI 的 download_file 仍直接返回字节。 */
export const mcpDownloadDescription =
  "返回文件的临时下载地址，结果里不含文件内容。用返回的 curl 把文件保存到本地后再读取。";

export const downloadFileTool = {
  name: "download_file",
  title: "下载文件",
  description: "按流返回文件字节，支持单段 Range。响应体就是文件本身。",
  params: { id: fileIdParam },
  rest: { method: "GET", path: "/api/files/{id}/download" },
} as const;

export const createFolderTool = {
  name: "create_folder",
  title: "创建目录",
  description: "在指定目录下新建一个文件夹。",
  params: {
    path: pathParam,
    name: z.string().describe("目录名，不能包含 /"),
  },
  rest: { method: "POST", path: "/api/files/folders" },
} as const;

/**
 * MCP 上传入口。不进入 OpenAPI 工具清单：字节走 PUT /api/files/content，而不是 JSON。
 * 权限沿用 upload_file。
 */
export const beginUploadTool = {
  name: "begin_upload",
  title: "申请上传",
  description: `为本地文件申请一次流式上传，同名时覆盖。只提交目录、文件名和可选 MIME，不要提交文件内容。结果里的 curl 以 application/octet-stream 把本地文件 PUT 到临时地址，并带上 Content-Length。链接 ${TRANSFER_TOKEN_TTL_MINUTES} 分钟内有效。上传完成前 list_files 看不到该文件。`,
  params: {
    path: pathParam,
    filename: z.string().describe("文件名，可带相对路径以自动建中间目录"),
    contentType: z.string().optional().describe("MIME 类型，可省略"),
  },
} as const;

export const uploadFileTool = {
  name: "upload_file",
  title: "上传文件",
  description:
    "把原始字节流上传到指定目录，同名时覆盖。HTTP Content-Type 使用 application/octet-stream，并带 Content-Length。目录、文件名和 MIME 放在查询参数里。",
  params: {
    path: pathParam,
    filename: z.string().describe("文件名，可带相对路径以自动建中间目录"),
    contentType: z.string().optional().describe("MIME 类型，可省略，服务端按扩展名推断"),
  },
  rest: { method: "PUT", path: "/api/files/content" },
} as const;

export const renameFileTool = {
  name: "rename_file",
  title: "重命名文件",
  description: "重命名一个文件（目录暂不支持）。",
  params: {
    id: fileIdParam,
    name: z.string().describe("新名称，不能包含 /"),
  },
  rest: { method: "PUT", path: "/api/files/{id}" },
} as const;

export const trashFileTool = {
  name: "trash_file",
  title: "移入回收站",
  description: "将文件或目录移入回收站。",
  params: { id: fileIdParam },
  rest: { method: "POST", path: "/api/files/{id}/trash" },
} as const;

export const restoreFileTool = {
  name: "restore_file",
  title: "从回收站恢复",
  description: "将回收站中的文件或目录恢复到原路径。",
  params: { id: fileIdParam },
  rest: { method: "POST", path: "/api/files/{id}/restore" },
} as const;

export const purgeFileTool = {
  name: "purge_file",
  title: "彻底删除",
  description: "彻底删除文件或目录，并清理对象存储。",
  params: { id: fileIdParam },
  rest: { method: "DELETE", path: "/api/files/{id}" },
} as const;

export const createPreviewLinkTool = {
  name: "create_preview_link",
  title: "签发预览链接",
  description:
    "为单个文件签发永久嵌入预览链接。令牌可公开访问、不过期，拼成 /embed/{token} 后可放进 iframe。同一文件反复签发得到同一链接；删除文件后失效。打开链接不需要再带授权。",
  params: { id: fileIdParam },
  rest: { method: "POST", path: "/api/files/{id}/preview-link" },
} as const;

/** 全部工具，顺序即 OpenAPI / MCP 文档输出的顺序。 */
export const TOOL_DEFINITIONS = [
  listFilesTool,
  listTrashTool,
  downloadFileTool,
  createFolderTool,
  uploadFileTool,
  renameFileTool,
  trashFileTool,
  restoreFileTool,
  purgeFileTool,
  createPreviewLinkTool,
] as const;
