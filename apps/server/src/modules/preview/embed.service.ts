import { createHmac, timingSafeEqual } from "node:crypto";
import { config, isProduction } from "../../config/env.js";
import { FileError } from "../../shared/errors.js";

/** 预览令牌载荷：f=文件 id，u=所有者 id。不过期。 */
export type EmbedTokenPayload = {
  fileId: string;
  ownerId: string;
};

const DEV_FALLBACK_SECRET = "file-manage-local-preview-secret";

function secret(): string {
  if (config.previewLinkSecret) return config.previewLinkSecret;
  if (!isProduction) return DEV_FALLBACK_SECRET;
  throw new FileError("未配置 PREVIEW_LINK_SECRET，无法生成预览链接", 500);
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

/**
 * 签发单文件预览令牌。
 * 无状态、不过期：令牌只含文件与所有者，服务端用 HMAC 校验，无需建表。
 * 同一文件反复签发得到同一链接。调用方必须已登录或持有 OAuth / 访问令牌；
 * 打开链接本身不再校验登录态，以便放进 iframe。
 */
export function createEmbedToken(fileId: string, ownerId: string) {
  const payload = Buffer.from(JSON.stringify({ f: fileId, u: ownerId })).toString("base64url");
  return { token: `${payload}.${sign(payload)}` };
}

/** 校验令牌；签名不匹配或载荷不符时返回 null。 */
export function verifyEmbedToken(token: string): EmbedTokenPayload | null {
  const trimmed = token.trim();
  const dot = trimmed.lastIndexOf(".");
  if (dot <= 0 || dot >= trimmed.length - 1) return null;

  const payload = trimmed.slice(0, dot);
  const provided = trimmed.slice(dot + 1);
  const expected = sign(payload);
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      f?: unknown;
      u?: unknown;
    };
    if (typeof parsed.f !== "string" || typeof parsed.u !== "string") return null;
    return { fileId: parsed.f, ownerId: parsed.u };
  } catch {
    return null;
  }
}
