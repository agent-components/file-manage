import { createHmac, timingSafeEqual } from "node:crypto";
import { config, isProduction } from "../../config/env.js";
import { FileError } from "../../shared/errors.js";

/** 上传、下载临时链接的有效期。校验发生在传输开始前，传的过程中不会因为到期被掐断。 */
export const TRANSFER_TOKEN_TTL_MS = 15 * 60 * 1000;
export const TRANSFER_TOKEN_TTL_MINUTES = TRANSFER_TOKEN_TTL_MS / 60_000;

export type PutTransferClaims = {
  ownerId: string;
  parentPath: string;
  filename: string;
  contentType?: string;
  exp: number;
};

export type GetTransferClaims = {
  ownerId: string;
  fileId: string;
  exp: number;
};

const DEV_FALLBACK_SECRET = "file-manage-local-preview-secret";

function secret(): string {
  if (config.previewLinkSecret) return config.previewLinkSecret;
  if (!isProduction) return DEV_FALLBACK_SECRET;
  throw new FileError("未配置 PREVIEW_LINK_SECRET，无法签发传输链接", 500);
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function encode(body: object, ttlMs: number): { token: string; expiresAt: Date } {
  const exp = Date.now() + ttlMs;
  const payload = Buffer.from(JSON.stringify({ ...body, exp })).toString("base64url");
  return {
    token: `${payload}.${sign(payload)}`,
    expiresAt: new Date(exp),
  };
}

/** 校验签名并解析载荷；签名不匹配、过期或结构不对时返回 null。 */
function readPayload(token: string): Record<string, unknown> | null {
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
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const exp = (parsed as { exp?: unknown }).exp;
    if (typeof exp !== "number" || exp <= Date.now()) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function createPutTransferToken(
  claims: Omit<PutTransferClaims, "exp">,
  ttlMs = TRANSFER_TOKEN_TTL_MS
) {
  return encode(
    {
      k: "put",
      u: claims.ownerId,
      p: claims.parentPath,
      n: claims.filename,
      ...(claims.contentType ? { c: claims.contentType } : {}),
    },
    ttlMs
  );
}

export function createGetTransferToken(
  claims: Omit<GetTransferClaims, "exp">,
  ttlMs = TRANSFER_TOKEN_TTL_MS
) {
  return encode({ k: "get", u: claims.ownerId, f: claims.fileId }, ttlMs);
}

export function readPutTransferToken(token: string): PutTransferClaims | null {
  const parsed = readPayload(token);
  if (!parsed || parsed.k !== "put") return null;
  if (typeof parsed.u !== "string" || typeof parsed.p !== "string" || typeof parsed.n !== "string") {
    return null;
  }
  if (parsed.n.trim() === "") return null;
  if (parsed.c !== undefined && typeof parsed.c !== "string") return null;
  return {
    ownerId: parsed.u,
    parentPath: parsed.p,
    filename: parsed.n,
    contentType: typeof parsed.c === "string" ? parsed.c : undefined,
    exp: parsed.exp as number,
  };
}

export function readGetTransferToken(token: string): GetTransferClaims | null {
  const parsed = readPayload(token);
  if (!parsed || parsed.k !== "get") return null;
  if (typeof parsed.u !== "string" || typeof parsed.f !== "string" || parsed.f.trim() === "") {
    return null;
  }
  return { ownerId: parsed.u, fileId: parsed.f, exp: parsed.exp as number };
}

/** 带 token 的流式传输地址。上传 PUT、下载 GET 都走这条路径。 */
export function transferContentUrl(origin: string, token: string): string {
  const url = new URL("/api/files/content", origin);
  url.searchParams.set("token", token);
  return url.toString();
}
