import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AuthUser } from "@file-manage/shared";
import type { OAuthScope } from "../modules/oauth/scopes.js";
import { scopeForOperation } from "../modules/oauth/scopes.js";
import { prisma } from "../infra/prisma.js";
import {
  createFolder,
  listChildren,
  listTrash,
  moveToTrash,
  purgeFile,
  renameFile,
  resolveUploadTarget,
  restoreFile,
  toFileListItem,
} from "../modules/files/file.service.js";
import {
  TRANSFER_TOKEN_TTL_MINUTES,
  createGetTransferToken,
  createPutTransferToken,
  transferContentUrl,
} from "../modules/files/transfer-token.js";
import { createEmbedToken } from "../modules/preview/embed.service.js";
import {
  beginUploadTool,
  createFolderTool,
  createPreviewLinkTool,
  downloadFileTool,
  listFilesTool,
  listTrashTool,
  mcpDownloadDescription,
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
  /** null 表示非 OAuth；OAuth 令牌只注册 scope 允许的工具。 */
  scopes: readonly OAuthScope[] | null;
  /** null 表示非 PAT；个人访问令牌只注册 permissions 允许的工具。 */
  permissions: readonly string[] | null;
};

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

function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;
const MUTATING = { readOnlyHint: false, openWorldHint: false } as const;

export function registerFileTools(server: McpServer, ctx: McpRequestContext) {
  const allow = (name: string) => {
    if (ctx.permissions) return ctx.permissions.includes(name);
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
        description: mcpDownloadDescription,
        inputSchema: downloadFileTool.params,
        annotations: READ_ONLY,
      },
      async ({ id }) => {
        try {
          const row = await prisma.file.findFirst({ where: { id, ownerId: ctx.user.id } });
          if (!row || !row.storageKey || row.kind !== "FILE") {
            return toolError("文件不存在");
          }

          const { token, expiresAt } = createGetTransferToken({
            ownerId: ctx.user.id,
            fileId: row.id,
          });
          const url = transferContentUrl(ctx.baseUrl, token);
          return textResult({
            ...toFileListItem(row),
            url,
            method: "GET",
            expiresAt: expiresAt.toISOString(),
            curl: `curl -fL -o LOCAL_FILE ${shellSingleQuote(url)}`,
            note: `把 LOCAL_FILE 换成要保存到的本地路径。链接 ${TRANSFER_TOKEN_TTL_MINUTES} 分钟内有效。结果里没有文件内容。`,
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
      beginUploadTool.name,
      {
        title: beginUploadTool.title,
        description: beginUploadTool.description,
        inputSchema: beginUploadTool.params,
        annotations: MUTATING,
      },
      async ({ path, filename, contentType }) => {
        try {
          const parentPath = path ?? "";
          resolveUploadTarget(parentPath, filename, contentType);
          const { token, expiresAt } = createPutTransferToken({
            ownerId: ctx.user.id,
            parentPath,
            filename,
            contentType,
          });
          const url = transferContentUrl(ctx.baseUrl, token);
          return textResult({
            url,
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            expiresAt: expiresAt.toISOString(),
            curl: `curl -f -X PUT -H "Content-Type: application/octet-stream" --data-binary @LOCAL_FILE ${shellSingleQuote(url)}`,
            note: `把 LOCAL_FILE 换成本地文件的实际路径，路径含空格时写成 --data-binary @'路径'。链接 ${TRANSFER_TOKEN_TTL_MINUTES} 分钟内有效。不要把文件内容或 base64 发回对话；上传完成后再 list_files。`,
          });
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

  if (allow(createPreviewLinkTool.name))
    server.registerTool(
      createPreviewLinkTool.name,
      {
        title: createPreviewLinkTool.title,
        description: createPreviewLinkTool.description,
        inputSchema: createPreviewLinkTool.params,
        annotations: READ_ONLY,
      },
      async ({ id }) => {
        try {
          const row = await prisma.file.findFirst({
            where: { id, ownerId: ctx.user.id, deletedAt: null },
          });
          if (!row) return toolError("文件不存在");
          if (row.kind === "FOLDER") return toolError("文件夹不支持嵌入预览");

          const { token } = createEmbedToken(row.id, ctx.user.id);
          const url = `${ctx.baseUrl}/embed/${encodeURIComponent(token)}`;
          return textResult({
            token,
            url,
            note: "链接不过期，可直接作为 iframe 的 src。同一文件反复签发得到同一地址。打开时不需要 Authorization。文件删除后失效。",
          });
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
