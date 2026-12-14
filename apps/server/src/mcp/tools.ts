import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { AuthUser } from "@file-manage/shared";
import type { OAuthScope } from "../modules/oauth/scopes.js";
import { scopeForOperation } from "../modules/oauth/scopes.js";
import { prisma } from "../infra/prisma.js";
import {
  createFolder,
  deleteFile,
  listChildren,
  renameFile,
  resolveUploadTarget,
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
  deleteFileTool,
  listFilesTool,
  mcpDownloadDescription,
  renameFileTool,
  uploadFileTool,
} from "../shared/tool-definitions.js";
import { parentPath } from "@file-manage/shared";
import { isAppError } from "../shared/errors.js";
import { assertInsideRoot, pathWithinRoot, resolveMcpPath } from "./root.js";

export type McpRequestContext = {
  user: AuthUser;
  /** 拼接下载绝对链接用，如 https://example.com */
  baseUrl: string;
  /** null 表示非 OAuth；OAuth 令牌只注册 scope 允许的工具。 */
  scopes: readonly OAuthScope[] | null;
  /** null 表示非 PAT；个人访问令牌只注册 permissions 允许的工具。 */
  permissions: readonly string[] | null;
  /** 空字符串表示整个账号。非空时工具 path 相对该目录，且不能访问目录外文件。 */
  root: string;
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

function present(root: string, data: unknown): unknown {
  if (!root || !data || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map((item) => present(root, item));
  const record = data as Record<string, unknown>;
  const next = { ...record };
  if (typeof next.path === "string") {
    const absolute = next.path;
    const relative = pathWithinRoot(absolute, root);
    next.path = relative;
    if (!parentPath(relative)) next.parentId = null;
    if (typeof next.storageKey === "string" && absolute) {
      const suffix = `/${absolute}`;
      if (next.storageKey.endsWith(suffix)) {
        next.storageKey = relative
          ? `${next.storageKey.slice(0, -suffix.length)}/${relative}`
          : next.storageKey.slice(0, -suffix.length);
      }
    }
  }
  if (Array.isArray(next.list)) next.list = next.list.map((item) => present(root, item));
  return next;
}

async function ownedInsideRoot(ctx: McpRequestContext, id: string) {
  const row = await prisma.file.findFirst({
    where: { id, ownerId: ctx.user.id, deletedAt: null },
  });
  if (!row) return null;
  assertInsideRoot(row.path, ctx.root);
  return row;
}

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
          return textResult(
            present(ctx.root, {
              list: await listChildren(ctx.user.id, resolveMcpPath(ctx.root, path)),
            })
          );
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
          const row = await ownedInsideRoot(ctx, id);
          if (!row || !row.storageKey || row.kind !== "FILE") {
            return toolError("文件不存在");
          }

          const { token, expiresAt } = createGetTransferToken({
            ownerId: ctx.user.id,
            fileId: row.id,
          });
          const url = transferContentUrl(ctx.baseUrl, token);
          return textResult({
            ...((present(ctx.root, toFileListItem(row)) ?? {}) as object),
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
          return textResult(
            present(ctx.root, await createFolder(ctx.user.id, resolveMcpPath(ctx.root, path), name))
          );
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
          const parentPath = resolveMcpPath(ctx.root, path);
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
          if (!(await ownedInsideRoot(ctx, id))) return toolError("文件不存在");
          return textResult(present(ctx.root, await renameFile(ctx.user.id, id, name)));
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
          const row = await ownedInsideRoot(ctx, id);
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

  if (allow(deleteFileTool.name))
    server.registerTool(
      deleteFileTool.name,
      {
        title: deleteFileTool.title,
        description: deleteFileTool.description,
        inputSchema: deleteFileTool.params,
        annotations: DESTRUCTIVE,
      },
      async ({ id }) => {
        try {
          if (!(await ownedInsideRoot(ctx, id))) return toolError("文件不存在");
          await deleteFile(ctx.user.id, id);
          return textResult({ ok: true });
        } catch (error) {
          return toolCatch(error);
        }
      }
    );
}
