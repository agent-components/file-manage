import { config } from "../../config/env.js";

/** OAuth 授权配置。issuer 按请求 Host / 反代头推导，不写死环境变量。 */
export const oauthConfig = {
  enabled: config.oauthEnabled,
  accessTokenTtlSec: config.oauthAccessTokenTtlSec,
  refreshTokenTtlSec: config.oauthRefreshTokenTtlSec,
  codeTtlSec: config.oauthCodeTtlSec,
  allowLoopback: config.oauthAllowLoopback,
};
