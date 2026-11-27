/**
 * 对象存储桶名推导 —— 每个用户一个桶。
 *
 * 放在 shared 包里是因为桶名规则需要被服务端和运维脚本共用，
 * 且是纯函数，便于单测（不依赖 MinIO 连接）。
 */

/** S3 桶名长度上限。 */
const MAX_BUCKET_NAME_LENGTH = 63;

/**
 * 把任意字符（宿主用户 id 可能是 UUID、邮箱、甚至含大写与中文）转成
 * S3/MinIO 合法的桶名片段：仅保留小写字母、数字、点和连字符，
 * 且不以点或连字符开头/结尾。
 */
export function slugifyBucketPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+/, "")
    .replace(/[.-]+$/, "");
}

/**
 * 用户 id 的 64 位短哈希（两个独立的 FNV-1a 变体拼接）。
 *
 * 桶名只需要低碰撞的短标识，不需要密码学强度。用 64 位是因为
 * 32 位哈希在万级用户时生日碰撞概率已到百分之量级 ——
 * 一次碰撞就意味着两个用户共用同一个桶，文件会互相覆盖。
 * 这里用纯 JS 实现，避免 shared 包（前端也在用）引入 node:crypto。
 */
export function hashUserId(userId: string): string {
  return `${fnv1a(userId, 0x811c9dc5)}${fnv1a(userId, 0x9e3779b9)}`;
}

function fnv1a(value: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // 再做一轮混淆，避免低位字符差异只体现在哈希末尾。
  // 注意：^ 的结果是有符号 int32，必须 >>> 0 转回无符号，
  // 否则 toString(16) 会带上负号。
  hash = (hash ^ (hash >>> 16)) >>> 0;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash = (hash ^ (hash >>> 13)) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

/**
 * 由用户 id 确定性推导桶名。
 *
 * 形如 `<prefix>-<ownerId 可读片段>-<ownerId 哈希前 16 位>`：
 * - 可读片段方便在 MinIO 控制台里辨认归属；
 * - 哈希后缀保证不同 ownerId 不会撞名（slug 化会把大量 id 压成同一个值）；
 * - 总长控制在 63 以内，符合 S3 桶名长度限制。
 *
 * 确定性是关键：`File.storageKey` 只需存对象 key，配合 ownerId 即可还原
 * 出完整位置，无需在数据库里新增 bucket 列。
 */
export function bucketNameForUser(ownerId: string, prefix = "file-manage"): string {
  const safePrefix = slugifyBucketPart(prefix).slice(0, 40) || "file-manage";
  const hash = hashUserId(ownerId).slice(0, 16);

  // 预算剩余长度给可读片段：prefix + "-" + slug + "-" + hash
  const room = Math.max(0, MAX_BUCKET_NAME_LENGTH - safePrefix.length - hash.length - 2);
  const slug = slugifyBucketPart(ownerId).slice(0, room);
  const middle = slug ? `${slug}-` : "";

  return `${safePrefix}-${middle}${hash}`;
}
