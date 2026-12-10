import { prisma } from "../../infra/prisma.js";
import type { UpsertOAuthClientInput } from "./oauth-client.schema.js";
import { OAUTH_SCOPE_GROUPS, OAUTH_SCOPES } from "./scopes.js";

export class OAuthClientError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "OAuthClientError";
    this.status = status;
  }
}

function prismaCode(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  return "code" in error && typeof error.code === "string" ? error.code : "";
}

function normalizeScopes(values: string[]): string[] {
  const picked = new Set(values);
  return OAUTH_SCOPES.filter((scope) => picked.has(scope));
}

export function oauthScopeCatalog() {
  return {
    scopes: [...OAUTH_SCOPES],
    groups: OAUTH_SCOPE_GROUPS,
  };
}

function serialize(row: {
  id: string;
  clientId: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  redirectUris: string[];
  allowedScopes: string[];
  isPublic: boolean;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    clientId: row.clientId,
    name: row.name,
    description: row.description,
    logoUrl: row.logoUrl,
    redirectUris: row.redirectUris,
    allowedScopes: row.allowedScopes,
    isPublic: row.isPublic,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listOAuthClients() {
  const rows = await prisma.oauthClient.findMany({ orderBy: { createdAt: "desc" } });
  return { list: rows.map(serialize) };
}

export async function upsertOAuthClient(input: UpsertOAuthClientInput) {
  const allowedScopes = normalizeScopes(input.allowedScopes);
  if (allowedScopes.length === 0) throw new OAuthClientError("请至少选择一个授权范围");

  const redirectUris = [...new Set(input.redirectUris.map((uri) => uri.trim()).filter(Boolean))];
  if (redirectUris.length === 0) throw new OAuthClientError("请至少填写一个回调地址");

  const data = {
    name: input.name,
    description: input.description?.trim() || null,
    logoUrl: input.logoUrl?.trim() || null,
    redirectUris,
    allowedScopes,
    isPublic: input.isPublic,
    enabled: input.enabled,
  };

  try {
    if (input.id) {
      const row = await prisma.oauthClient.update({ where: { id: input.id }, data });
      return serialize(row);
    }
    const row = await prisma.oauthClient.create({
      data: { clientId: input.clientId, ...data },
    });
    return serialize(row);
  } catch (error) {
    if (error instanceof OAuthClientError) throw error;
    if (prismaCode(error) === "P2025") throw new OAuthClientError("应用不存在", 404);
    if (prismaCode(error) === "P2002") throw new OAuthClientError("client_id 已存在", 409);
    throw error;
  }
}

/** 删除应用，并清掉它签发过的授权码和令牌。 */
export async function removeOAuthClient(id: string) {
  const client = await prisma.oauthClient.findUnique({
    where: { id },
    select: { clientId: true },
  });
  if (!client) throw new OAuthClientError("应用不存在", 404);

  await prisma.$transaction([
    prisma.oauthAccessToken.deleteMany({ where: { clientId: client.clientId } }),
    prisma.oauthRefreshToken.deleteMany({ where: { clientId: client.clientId } }),
    prisma.oauthAuthorizationCode.deleteMany({ where: { clientId: client.clientId } }),
    prisma.oauthGrant.deleteMany({ where: { clientId: client.clientId } }),
    prisma.oauthClient.delete({ where: { id } }),
  ]);
}
