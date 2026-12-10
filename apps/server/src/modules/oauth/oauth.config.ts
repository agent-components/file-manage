import { config } from "../../config/env.js";

/** OAuth 授权配置。issuer 优先用 APP_BASE_URL，缺省时由请求推导。 */
export const oauthConfig = {
  enabled: config.oauthEnabled,
  issuer: config.appBaseUrl.replace(/\/+$/, ""),
  accessTokenTtlSec: config.oauthAccessTokenTtlSec,
  refreshTokenTtlSec: config.oauthRefreshTokenTtlSec,
  codeTtlSec: config.oauthCodeTtlSec,
  allowLoopback: config.oauthAllowLoopback,
};
