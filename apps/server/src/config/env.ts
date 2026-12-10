/** 开关类环境变量：未设置或为 0/false 时关闭。 */
function readToggle(raw: string | undefined) {
  const value = raw?.trim().toLowerCase();
  if (!value) return false;
  return value !== "0" && value !== "false";
}

/** 正整数环境变量：非法或缺失时回退默认值。 */
function readPositiveInt(raw: string | undefined, fallback: number) {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/**
 * 运行时配置。所有环境变量在这里集中读取，避免散落在业务代码里。
 * 注意：本模块在 import 时求值，所以 `dotenv/config` 必须在入口文件最前面加载。
 */
export const config = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 3002),
  host: process.env.HOST || "0.0.0.0",
  /** 对外访问根地址，宿主回调、OAuth issuer、下载链接都用它 */
  appBaseUrl: process.env.APP_BASE_URL?.trim() || "",
  /** OAuth 2.0 总开关。未设置时开启；设为 0 / false 时关闭授权端点 */
  oauthEnabled:
    process.env.OAUTH_ENABLED?.trim().toLowerCase() !== "0" &&
    process.env.OAUTH_ENABLED?.trim().toLowerCase() !== "false",
  oauthAccessTokenTtlSec: readPositiveInt(process.env.OAUTH_ACCESS_TOKEN_TTL, 3600),
  oauthRefreshTokenTtlSec: readPositiveInt(process.env.OAUTH_REFRESH_TOKEN_TTL, 30 * 24 * 60 * 60),
  oauthCodeTtlSec: readPositiveInt(process.env.OAUTH_CODE_TTL, 60),
  /** 回环地址允许任意端口，方便桌面端 Authorization Code + PKCE */
  oauthAllowLoopback:
    process.env.OAUTH_ALLOW_LOOPBACK?.trim().toLowerCase() !== "0" &&
    process.env.OAUTH_ALLOW_LOOPBACK?.trim().toLowerCase() !== "false",
  /** 宿主 Harness Admin 源，用于服务端兑换 harness_sso */
  harnessOrigin: process.env.HARNESS_ORIGIN?.trim() || "",
  /** 本组件在宿主里的组件标识，兑换 harness_sso 时校验 */
  harnessComponentId: process.env.HARNESS_COMPONENT_ID?.trim() || "file-manage",
  /** MCP 服务开关：MCP_ENABLED 存在且不为 0 时暴露 /mcp 端点 */
  mcpEnabled: readToggle(process.env.MCP_ENABLED),
  /** 单文件大小上限（MB），默认 100 */
  maxFileSizeMb: readPositiveInt(process.env.MAX_FILE_SIZE_MB, 100),
  /** 嵌入预览链接签名密钥；生产环境必须配置，开发环境留空使用本地默认值 */
  previewLinkSecret: process.env.PREVIEW_LINK_SECRET?.trim() || "",
  /** 嵌入预览链接有效期（小时），默认 7 天 */
  previewLinkTtlMs: readPositiveInt(process.env.PREVIEW_LINK_TTL_HOURS, 168) * 60 * 60 * 1000,
} as const;

export const isProduction = config.nodeEnv === "production";
export const isTest = config.nodeEnv === "test";
