import { config } from "../../config/env.js";

/**
 * 未配置 PREVIEW_LINK_SECRET 时的签名密钥。
 * 预览链接和临时传输链接都只做 HMAC，缺省配置不能阻断签发。
 */
const BUILTIN_LINK_SECRET = "file-manage-local-preview-secret";

/** 配置了 PREVIEW_LINK_SECRET 时优先使用，便于轮换；否则用内置密钥。 */
export function linkSigningSecret(): string {
  return config.previewLinkSecret || BUILTIN_LINK_SECRET;
}
