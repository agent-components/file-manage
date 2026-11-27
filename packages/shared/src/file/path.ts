/** 归一化用户输入的相对路径：去掉首尾斜杠、合并重复斜杠。 */
export function normalizePath(input: string): string {
  return input
    .split("/")
    .filter(Boolean)
    .join("/");
}

/** 拼接父目录与文件名，得到规范化相对路径。 */
export function joinPath(parentPath: string | null | undefined, name: string): string {
  const parent = normalizePath(parentPath ?? "");
  const leaf = name.trim();
  return parent ? `${parent}/${leaf}` : leaf;
}

/** 取父目录路径，根目录返回空串。 */
export function parentPath(path: string): string {
  const normalized = normalizePath(path);
  const index = normalized.lastIndexOf("/");
  return index < 0 ? "" : normalized.slice(0, index);
}

/** 取路径最后一段（文件名）。 */
export function basename(path: string): string {
  const normalized = normalizePath(path);
  const index = normalized.lastIndexOf("/");
  return index < 0 ? normalized : normalized.slice(index + 1);
}

/** 判断路径是否命中指定的路径前缀。 */
export function isPathInside(path: string, prefix: string): boolean {
  const normalized = normalizePath(path);
  const target = normalizePath(prefix);
  if (!target) return true;
  return normalized === target || normalized.startsWith(`${target}/`);
}
