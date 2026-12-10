import type { FastifyReply, FastifyRequest } from "fastify";
import type { AuthUser } from "@file-manage/shared";
import { resolveBearerActor, type ApiAuthFailure } from "../../modules/oauth/actor.js";
import { noteOAuthTokenUse } from "../../modules/oauth/oauth.service.js";
import { scopeForOperation } from "../../modules/oauth/scopes.js";
import { noteApiTokenUse } from "../../modules/tokens/token.service.js";
import { isAppError } from "../../shared/errors.js";

/** REST / 嵌入预览接口对外开放 CORS。 */
export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, PUT, PATCH, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "Authorization, Content-Type, Accept",
};

/** 统一错误响应体。 */
export function openApiError(reply: FastifyReply, message: string, status = 400) {
  return reply
    .code(status as 400)
    .headers(CORS_HEADERS)
    .send({ message });
}

function failAuth(reply: FastifyReply, error: ApiAuthFailure) {
  if (error.wwwAuthenticate) reply.header("www-authenticate", error.wwwAuthenticate);
  return openApiError(reply, error.message, error.status);
}

/**
 * 解析 OpenAPI 调用方。
 * 登录会话可用全部接口；OAuth 按 scope 校验；个人访问令牌按 permissions 校验。
 */
export async function requireOpenApiUser(
  req: FastifyRequest,
  reply: FastifyReply,
  operation: string
): Promise<AuthUser | null> {
  const header = req.headers.authorization;
  const result = await resolveBearerActor(Array.isArray(header) ? header[0] : header);
  if (!result.ok) {
    failAuth(reply, result.error);
    return null;
  }

  if (result.actor.permissions) {
    if (!result.actor.permissions.includes(operation)) {
      failAuth(reply, {
        status: 403,
        message: "缺少操作权限",
        code: "INSUFFICIENT_PERMISSION",
        wwwAuthenticate: `Bearer error="insufficient_scope", scope="${operation}"`,
      });
      return null;
    }
    noteApiTokenUse(result.actor.token);
    return result.actor.user;
  }

  if (result.actor.scopes) {
    const required = scopeForOperation(operation);
    if (!required || !result.actor.scopes.includes(required)) {
      failAuth(reply, {
        status: 403,
        message: "缺少授权范围",
        code: "INSUFFICIENT_SCOPE",
        wwwAuthenticate: `Bearer error="insufficient_scope", scope="${required ?? ""}"`,
      });
      return null;
    }
    noteOAuthTokenUse(result.actor.token);
  }

  return result.actor.user;
}

/** 把业务错误转成 { message } + 状态码；未知错误继续向上抛。 */
export function replyWithError(reply: FastifyReply, error: unknown) {
  if (isAppError(error)) {
    return openApiError(reply, error.message, error.status);
  }
  throw error;
}

/** 读取 query 参数。 */
export function queryOf(req: FastifyRequest) {
  return req.query as Record<string, string | undefined>;
}

/** 读取 path 参数。 */
export function paramsOf<T>(req: FastifyRequest): T {
  return req.params as T;
}
