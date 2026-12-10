import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AuthUser } from "@file-manage/shared";
import type { OAuthScope } from "../modules/oauth/scopes.js";
import { scopeForOperation } from "../modules/oauth/scopes.js";
import { prisma } from "../infra/prisma.js";
import { getObjectBuffer } from "../infra/storage.js";
import {
  createFolder,
  listChildren,
  listTrash,
  moveToTrash,
  purgeFile,
  renameFile,
  restoreFile,
  toFileDetail,
  uploadFile,
} from "../modules/files/file.service.js";
import {
  createFolderTool,
  downloadFileTool,
  listFilesTool,
  listTrashTool,
  purgeFileTool,
  renameFileTool,
  restoreFileTool,
  trashFileTool,
  uploadFileTool,
} from "../shared/tool-definitions.js";
import { isAppError } from "../shared/errors.js";

export type McpRequestContext = {
  user: AuthUser;
  /** 拼接下载绝对链接用，如 https://example.com */
  baseUrl: string;
  /** null 表示登录会话，注册全部工具；OAuth 令牌只注册 scope 允许的工具。 */
  scopes: readonly OAuthScope[] | null;
};

/** MCP 内联返回 base64 的体积上限，超过则只给需鉴权的下载 URL。 */
const INLINE_BASE64_MAX_BYTES = 1_048_576;

function textResult(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: typeof data === "string" ? data : JSON.stringify(data, null, 2),
      },
    ],
  };
}

function toolError(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

/** 业务错误转成工具错误；未知错误继续向上抛。 */
function toolCatch(error: unknown): CallToolResult {
  if (isAppError(error)) return toolError(error.message);
  throw error;
}

function stripBase64(raw: string): string {
  const trimmed = raw.trim();
  const comma = trimmed.indexOf(",");
  if (trimmed.startsWith("data:") && comma >= 0) return trimmed.slice(comma + 1);
  return trimmed;
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const MUTATING = { readOnlyHint: false, openWorldHint: false } as const;

export function registerFileTools(server: McpServer, ctx: McpRequestContext) {
  const allow = (name: string) => {
    if (!ctx.scopes) return true;
    const scope = scopeForOperation(name);
    return scope !== null && ctx.scopes.includes(scope);
  };

  if (allow(listFilesTool.name))
    server.registerTool(
      listFilesTool.name,
      {
        title: listFilesTool.title,
        description: listFilesTool.description,
        inputSchema: listFilesTool.params,
        annotations: READ_ONLY,
      },
      async ({ path }) => {
        try {
          return textResult({ list: await listChildren(ctx.user.id, path ?? "") });
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(listTrashTool.name))
    server.registerTool(
      listTrashTool.name,
      {
        title: listTrashTool.title,
        description: listTrashTool.description,
        inputSchema: listTrashTool.params,
        annotations: READ_ONLY,
      },
      async () => {
        try {
          return textResult({ list: await listTrash(ctx.user.id) });
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(downloadFileTool.name))
    server.registerTool(
      downloadFileTool.name,
      {
        title: downloadFileTool.title,
        description: downloadFileTool.description,
        inputSchema: downloadFileTool.params,
        annotations: READ_ONLY,
      },
      async ({ id }) => {
        try {
          const row = await prisma.file.findFirst({ where: { id, ownerId: ctx.user.id } });
          if (!row || !row.storageKey || row.kind !== "FILE") {
            return toolError("文件不存在");
          }

          const detail = toFileDetail(row);
          const url = `${ctx.baseUrl}/api/files/${row.id}/download`;

          if (Number(row.size) > INLINE_BASE64_MAX_BYTES) {
            return textResult({
              ...detail,
              url,
              method: "GET",
              note: "文件较大，未内联 base64；请用 Authorization: Bearer 访问 url 下载。",
            });
          }

          const buffer = await getObjectBuffer(ctx.user.id, row.storageKey);
          return textResult({
            ...detail,
            url,
            method: "GET",
            base64: buffer.toString("base64"),
            note: "已内联 base64；亦可带 Bearer 访问 url。",
          });
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(createFolderTool.name))
    server.registerTool(
      createFolderTool.name,
      {
        title: createFolderTool.title,
        description: createFolderTool.description,
        inputSchema: createFolderTool.params,
        annotations: MUTATING,
      },
      async ({ path, name }) => {
        try {
          return textResult(await createFolder(ctx.user.id, path ?? "", name));
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(uploadFileTool.name))
    server.registerTool(
      uploadFileTool.name,
      {
        title: uploadFileTool.title,
        description: uploadFileTool.description,
        inputSchema: uploadFileTool.params,
        annotations: MUTATING,
      },
      async ({ path, filename, contentType, base64 }) => {
        try {
          const buffer = Buffer.from(stripBase64(base64), "base64");
          return textResult(
            await uploadFile(ctx.user.id, path ?? "", filename, buffer, contentType)
          );
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(renameFileTool.name))
    server.registerTool(
      renameFileTool.name,
      {
        title: renameFileTool.title,
        description: renameFileTool.description,
        inputSchema: renameFileTool.params,
        annotations: MUTATING,
      },
      async ({ id, name }) => {
        try {
          return textResult(await renameFile(ctx.user.id, id, name));
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(trashFileTool.name))
    server.registerTool(
      trashFileTool.name,
      {
        title: trashFileTool.title,
        description: trashFileTool.description,
        inputSchema: trashFileTool.params,
        annotations: MUTATING,
      },
      async ({ id }) => {
        try {
          return textResult(await moveToTrash(ctx.user.id, id));
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(restoreFileTool.name))
    server.registerTool(
      restoreFileTool.name,
      {
        title: restoreFileTool.title,
        description: restoreFileTool.description,
        inputSchema: restoreFileTool.params,
        annotations: MUTATING,
      },
      async ({ id }) => {
        try {
          return textResult(await restoreFile(ctx.user.id, id));
        } catch (error) {
          return toolCatch(error);
        }
      }
    );

  if (allow(purgeFileTool.name))
    server.registerTool(
      purgeFileTool.name,
      {
        title: purgeFileTool.title,
        description: purgeFileTool.description,
        inputSchema: purgeFileTool.params,
        annotations: DESTRUCTIVE,
      },
      async ({ id }) => {
        try {
          await purgeFile(ctx.user.id, id);
          return textResult({ ok: true });
        } catch (error) {
          return toolCatch(error);
        }
      }
    );
}
