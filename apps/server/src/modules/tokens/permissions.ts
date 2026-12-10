import { TOOL_DEFINITIONS } from "../../shared/tool-definitions.js";
import { scopeForOperation } from "../oauth/scopes.js";

function groupForOperation(name: string) {
  return scopeForOperation(name) === "files:read" ? "读取" : "写入";
}

/** 令牌可选权限：与 OpenAPI / MCP 操作一一对应。 */
export const API_PERMISSIONS = [
  ...TOOL_DEFINITIONS.map((tool) => ({
    key: tool.name,
    group: groupForOperation(tool.name),
    label: tool.title,
    method: tool.rest.method,
    path: tool.rest.path,
  })),
];

export type ApiPermissionKey = (typeof API_PERMISSIONS)[number]["key"];

const permissionKeySet = new Set<string>(API_PERMISSIONS.map((item) => item.key));

export function normalizePermissions(keys: string[]): ApiPermissionKey[] {
  const picked = new Set(keys);
  return API_PERMISSIONS.flatMap((item) => (picked.has(item.key) ? [item.key] : []));
}

export function isApiPermissionKey(key: string): key is ApiPermissionKey {
  return permissionKeySet.has(key);
}
