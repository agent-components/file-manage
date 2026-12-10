import { z } from "zod";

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

export const downloadFileTool = {
  name: "download_file",
  title: "下载文件",
  description: "下载指定文件的二进制内容。",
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

export const uploadFileTool = {
  name: "upload_file",
  title: "上传文件",
  description: "上传文件到指定目录；同名时覆盖。",
  params: {
    path: pathParam,
    filename: z.string().describe("文件名，可带相对路径以自动建中间目录"),
    contentType: z.string().optional().describe("MIME 类型，可省略"),
    base64: z.string().describe("文件内容的 base64，可带 data URL 前缀"),
  },
  rest: { method: "POST", path: "/api/files" },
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
] as const;
