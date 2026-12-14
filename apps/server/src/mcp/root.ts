import { isPathInside, joinPath, normalizePath } from "@file-manage/shared";
import { FileError } from "../shared/errors.js";

/** 请求头只能放 ASCII，中文目录按路径段百分号编码，斜杠保留。 */
export function decodeMcpRoot(value: string): string {
  try {
    return value
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");
  } catch {
    throw new FileError("文件不存在");
  }
}

/** 解析请求头 X-File-Root。空值表示不限制，操作整个账号。 */
export function parseMcpRoot(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw == null || raw === "") return "";
  if (typeof raw !== "string") throw new FileError("文件不存在");
  return assertRelativePath(decodeMcpRoot(raw));
}

/** 拒绝跳出目录的路径，并去掉首尾斜杠。 */
export function assertRelativePath(input: string): string {
  if (input.split("/").some((part) => part === "..")) {
    throw new FileError("文件不存在");
  }
  return normalizePath(input);
}

/** 把工具参数 path 解析到 root 之下。root 为空时 path 相对网盘根。 */
export function resolveMcpPath(root: string, relative: string | undefined): string {
  const rel = assertRelativePath(relative ?? "");
  if (!root) return rel;
  return rel ? joinPath(root, rel) : root;
}

export function assertInsideRoot(path: string, root: string) {
  const normalized = normalizePath(path);
  const base = normalizePath(root);
  // 操作目录本身对调用方是根，不能被当成一个可见的目录项。
  if (base && (!isPathInside(normalized, base) || normalized === base)) {
    throw new FileError("文件不存在");
  }
}

/** 把存储路径改写成相对操作目录的路径，方便模型继续用相对 path。 */
export function pathWithinRoot(path: string, root: string): string {
  if (!root) return path;
  const normalized = normalizePath(path);
  if (normalized === root) return "";
  if (normalized.startsWith(`${root}/`)) return normalized.slice(root.length + 1);
  return normalized;
}
