import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { publicOrigin } from "../../http/docs.routes.js";
import { extractBearerToken, findUserByToken } from "../auth/auth.service.js";
import { oauthConfig } from "./oauth.config.js";
import {
  ACCESS_TOKEN_PREFIX,
  OAuthRequestError,
  createConsent,
  exchangeAuthorizationCode,
  getAuthorizationInfo,
  refreshAccessToken,
  resolveOAuthAccessToken,
  revokeOAuthToken,
} from "./oauth.service.js";
import { OAUTH_SCOPE_GROUPS, OAUTH_SCOPES } from "./scopes.js";

const noStore = {
  "cache-control": "no-store",
  pragma: "no-cache",
};

function ensureFormParser(app: FastifyInstance) {
  if (app.hasContentTypeParser("application/x-www-form-urlencoded")) return;
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_request, body, done) => {
      const text = typeof body === "string" ? body : body.toString("utf8");
      done(null, Object.fromEntries(new URLSearchParams(text)));
    }
  );
}

function asRecord(body: unknown): Record<string, string> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (typeof value === "string") result[key] = value;
    else if (typeof value === "number" || typeof value === "boolean") result[key] = String(value);
  }
  return result;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asScopeList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") return value.split(/\s+/).filter(Boolean);
  return [];
}

function sendOAuthError(reply: FastifyReply, error: unknown) {
  if (error instanceof OAuthRequestError) {
    return reply.code(error.status).headers(noStore).send({
      error: error.error,
      error_description: error.message,
      code: error.code,
    });
  }
  console.error(error);
  return reply.code(500).headers(noStore).send({
    error: "server_error",
    error_description: "服务器内部错误",
    code: "SERVER_ERROR",
  });
}

function issuerOf(req: FastifyRequest): string {
  return publicOrigin(req);
}

function sendToken(
  reply: FastifyReply,
  payload: { accessToken: string; refreshToken: string; expiresIn: number; scope: string[] }
) {
  return reply
    .code(200)
    .headers(noStore)
    .send({
      access_token: payload.accessToken,
      token_type: "Bearer",
      expires_in: payload.expiresIn,
      refresh_token: payload.refreshToken,
      scope: payload.scope.join(" "),
    });
}

/** OAuth 2.0 授权码 + PKCE。控制台登录态只用于同意授权，不能拿来换访问令牌。 */
export function registerOAuthRoutes(app: FastifyInstance) {
  if (!oauthConfig.enabled) return;
  ensureFormParser(app);

  app.get("/api/oauth/scopes", async (_req, reply) => {
    return reply.send({ groups: OAUTH_SCOPE_GROUPS });
  });

  app.get("/api/oauth/authorize-info", async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    try {
      const info = await getAuthorizationInfo({
        clientId: query.client_id ?? "",
        redirectUri: query.redirect_uri ?? "",
        scope: (query.scope ?? "").split(/\s+/).filter(Boolean),
        state: query.state ?? "",
        codeChallenge: query.code_challenge ?? "",
        codeChallengeMethod: query.code_challenge_method ?? "S256",
      });
      return reply.headers(noStore).send(info);
    } catch (error) {
      return sendOAuthError(reply, error);
    }
  });

  app.post("/api/oauth/consent", async (req, reply) => {
    try {
      const header = req.headers.authorization;
      const token = extractBearerToken(Array.isArray(header) ? header[0] : header);
      const user = token ? await findUserByToken(token) : null;
      if (!user) {
        throw new OAuthRequestError("invalid_token", "请先登录", 401, "SESSION_REQUIRED");
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const decision = body.decision === "deny" ? "deny" : "approve";
      const redirectUrl = await createConsent(user.account, {
        clientId: asString(body.clientId).trim(),
        redirectUri: asString(body.redirectUri),
        scope: asScopeList(body.scope),
        state: asString(body.state),
        codeChallenge: asString(body.codeChallenge),
        codeChallengeMethod: asString(body.codeChallengeMethod) || "S256",
        decision,
      });
      return reply.headers(noStore).send({ redirectUrl });
    } catch (error) {
      return sendOAuthError(reply, error);
    }
  });

  app.post("/oauth/token", async (req, reply) => {
    try {
      const params = asRecord(req.body);
      const clientId = asString(params.client_id).trim();
      const grantType = asString(params.grant_type).trim();
      if (!clientId) {
        throw new OAuthRequestError("invalid_request", "缺少 client_id", 400, "CLIENT_ID_REQUIRED");
      }

      if (grantType === "authorization_code") {
        const code = asString(params.code);
        const redirectUri = asString(params.redirect_uri);
        const codeVerifier = asString(params.code_verifier);
        if (!code || !redirectUri || !codeVerifier) {
          throw new OAuthRequestError(
            "invalid_request",
            "缺少 code、redirect_uri 或 code_verifier",
            400,
            "PARAMS_MISSING"
          );
        }
        const payload = await exchangeAuthorizationCode({
          code,
          clientId,
          redirectUri,
          codeVerifier,
        });
        return sendToken(reply, payload);
      }

      if (grantType === "refresh_token") {
        const refreshToken = asString(params.refresh_token);
        if (!refreshToken) {
          throw new OAuthRequestError(
            "invalid_request",
            "缺少 refresh_token",
            400,
            "PARAMS_MISSING"
          );
        }
        const payload = await refreshAccessToken({
          refreshToken,
          clientId,
          scope: params.scope ? asScopeList(params.scope) : undefined,
        });
        return sendToken(reply, payload);
      }

      throw new OAuthRequestError(
        "unsupported_grant_type",
        "不支持的 grant_type",
        400,
        "GRANT_UNSUPPORTED"
      );
    } catch (error) {
      return sendOAuthError(reply, error);
    }
  });

  app.post("/oauth/revoke", async (req, reply) => {
    try {
      const params = asRecord(req.body);
      const token = asString(params.token);
      if (!token) {
        throw new OAuthRequestError("invalid_request", "缺少 token", 400, "PARAMS_MISSING");
      }
      await revokeOAuthToken({
        token,
        clientId: params.client_id ? asString(params.client_id) : undefined,
      });
      return reply.code(200).headers(noStore).send();
    } catch (error) {
      return sendOAuthError(reply, error);
    }
  });

  app.get("/oauth/userinfo", async (req, reply) => {
    try {
      const header = req.headers.authorization;
      const token = extractBearerToken(Array.isArray(header) ? header[0] : header);
      if (!token || !token.startsWith(ACCESS_TOKEN_PREFIX)) {
        throw new OAuthRequestError("invalid_token", "缺少访问令牌", 401, "TOKEN_INVALID");
      }
      const resolved = await resolveOAuthAccessToken(token);
      if (!resolved.ok) {
        throw new OAuthRequestError(
          "invalid_token",
          resolved.reason === "expired" ? "访问令牌已过期" : "访问令牌无效",
          401,
          resolved.reason === "expired" ? "TOKEN_EXPIRED" : "TOKEN_INVALID"
        );
      }
      return reply.send({
        sub: resolved.user.id,
        preferred_username: resolved.user.account,
        name: resolved.user.displayName,
      });
    } catch (error) {
      return sendOAuthError(reply, error);
    }
  });

  const metadata = async (req: FastifyRequest, reply: FastifyReply) => {
    const origin = issuerOf(req);
    return reply.send({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      userinfo_endpoint: `${origin}/oauth/userinfo`,
      scopes_supported: [...OAUTH_SCOPES],
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  };

  app.get("/.well-known/oauth-authorization-server", metadata);
  app.get("/.well-known/openid-configuration", metadata);
}
