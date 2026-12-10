import type { AuthUser } from "@file-manage/shared";
import { extractBearerToken, findUserByToken, toAuthUser } from "../auth/auth.service.js";
import { resolvePatActor } from "../tokens/token.service.js";
import { ACCESS_TOKEN_PREFIX, resolveOAuthAccessToken } from "./oauth.service.js";
import type { OAuthScope } from "./scopes.js";

export type ApiActor = {
  user: AuthUser;
  token: string;
  /** null 表示控制台登录会话，不按 scope 裁剪。 */
  scopes: OAuthScope[] | null;
  /** PAT 令牌的操作级权限；会话与 OAuth 为 null。 */
  permissions: string[] | null;
};

export type ApiAuthFailure = {
  status: 401 | 403;
  message: string;
  code: string;
  wwwAuthenticate?: string;
};

/**
 * 解析 OpenAPI / MCP 的 Bearer。
 * 登录会话拥有全部能力；fmo_ 为 OAuth 访问令牌；64 位 hex 为个人访问令牌（按 permissions 收紧）。
 */
export async function resolveBearerActor(
  authorization: string | undefined
): Promise<{ ok: true; actor: ApiActor } | { ok: false; error: ApiAuthFailure }> {
  const token = extractBearerToken(authorization);
  if (!token) {
    return {
      ok: false,
      error: {
        status: 401,
        message: "未登录",
        code: "TOKEN_MISSING",
        wwwAuthenticate: 'Bearer error="invalid_token"',
      },
    };
  }

  const session = await findUserByToken(token);
  if (session) {
    return {
      ok: true,
      actor: { user: toAuthUser(session), token, scopes: null, permissions: null },
    };
  }

  if (token.startsWith(ACCESS_TOKEN_PREFIX)) {
    const resolved = await resolveOAuthAccessToken(token);
    if (!resolved.ok) {
      const expired = resolved.reason === "expired";
      return {
        ok: false,
        error: {
          status: 401,
          message: expired ? "访问令牌已过期" : "访问令牌无效",
          code: expired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
          wwwAuthenticate: `Bearer error="invalid_token", error_description="${
            expired ? "token expired" : "invalid token"
          }"`,
        },
      };
    }

    return {
      ok: true,
      actor: {
        user: resolved.user,
        token,
        scopes: resolved.scopes,
        permissions: null,
      },
    };
  }

  const pat = await resolvePatActor(token);
  if (pat) {
    return {
      ok: true,
      actor: {
        user: pat.user,
        token,
        scopes: null,
        permissions: pat.permissions,
      },
    };
  }

  return {
    ok: false,
    error: {
      status: 401,
      message: "未登录",
      code: "TOKEN_INVALID",
      wwwAuthenticate: 'Bearer error="invalid_token"',
    },
  };
}
