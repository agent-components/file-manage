import { TOOL_DEFINITIONS } from "../../shared/tool-definitions.js";

/** 对外暴露的授权范围。新增文件工具时必须补进 OPERATION_SCOPE。 */
export const OAUTH_SCOPES = ["files:read", "files:write"] as const;

export type OAuthScope = (typeof OAUTH_SCOPES)[number];

const scopeSet = new Set<string>(OAUTH_SCOPES);

export function isOAuthScope(value: string): value is OAuthScope {
  return scopeSet.has(value);
}

type ToolName = (typeof TOOL_DEFINITIONS)[number]["name"];

/** 穷举映射：工具清单新增一项时，这里会因为缺少键而无法通过类型检查。 */
const OPERATION_SCOPE: Record<ToolName, OAuthScope> = {
  list_files: "files:read",
  list_trash: "files:read",
  download_file: "files:read",
  create_folder: "files:write",
  upload_file: "files:write",
  rename_file: "files:write",
  trash_file: "files:write",
  restore_file: "files:write",
  purge_file: "files:write",
};

/** 不在 MCP 工具清单里、但仍走 OpenAPI 的操作。 */
const EXTRA_SCOPE = {
  create_preview_link: "files:write",
} as const satisfies Record<string, OAuthScope>;

export function scopeForOperation(operation: string): OAuthScope | null {
  if (operation in OPERATION_SCOPE) return OPERATION_SCOPE[operation as ToolName];
  if (operation in EXTRA_SCOPE) return EXTRA_SCOPE[operation as keyof typeof EXTRA_SCOPE];
  return null;
}

/** 授权页分组展示。 */
export const OAUTH_SCOPE_GROUPS = [
  {
    title: "文件",
    scopes: [
      { scope: "files:read", label: "查看、下载你的文件，并浏览回收站" },
      { scope: "files:write", label: "上传、新建、重命名、删除文件，以及签发预览链接" },
    ],
  },
] as const;
