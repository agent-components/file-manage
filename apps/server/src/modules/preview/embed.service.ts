import { createHmac, timingSafeEqual } from "node:crypto";
import { config, isProduction } from "../../config/env.js";
import { FileError } from "../../shared/errors.js";

/** 预览令牌载荷：f=文件 id，u=所有者 id，exp=过期时间（毫秒） */
export type EmbedTokenPayload = {
  fileId: string;
  ownerId: string;
  exp: number;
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
 * 无状态：令牌只含文件/所有者/过期时间，服务端用 HMAC 校验，无需建表。
 */
export function createEmbedToken(fileId: string, ownerId: string, ttlMs = config.previewLinkTtlMs) {
  const exp = Date.now() + ttlMs;
  const payload = Buffer.from(JSON.stringify({ f: fileId, u: ownerId, exp })).toString("base64url");
  return {
    token: `${payload}.${sign(payload)}`,
    expiresAt: new Date(exp),
  };
}

/** 校验令牌；签名不匹配或已过期时返回 null。 */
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
      exp?: unknown;
    };
    if (
      typeof parsed.f !== "string" ||
      typeof parsed.u !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return { fileId: parsed.f, ownerId: parsed.u, exp: parsed.exp };
  } catch {
    return null;
  }
}
