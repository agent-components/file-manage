import { randomBytes } from "node:crypto";
import type { AuthUser } from "@file-manage/shared";
import { prisma } from "../../infra/prisma.js";
import { toAuthUser } from "../auth/auth.service.js";
import { hashApiToken } from "./hash.js";
import { API_PERMISSIONS, normalizePermissions } from "./permissions.js";

const TOKEN_LIMIT = 20;

export class TokenError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "TokenError";
    this.status = status;
  }
}

function isNameConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  const message = error instanceof Error ? error.message : "";
  const meta = "meta" in error ? error.meta : undefined;
  const targetValue =
    meta && typeof meta === "object" && meta !== null && "target" in meta
      ? meta.target
      : undefined;
  const target = Array.isArray(targetValue)
    ? targetValue.map(String).join(" ")
    : typeof targetValue === "string"
      ? targetValue
      : "";
  if (
    message.includes("api_tokens_account_name_key") ||
    target.includes("api_tokens_account_name_key") ||
    (code === "P2002" && target.includes("name"))
  ) {
    return true;
  }
  if ("cause" in error && error.cause) return isNameConflict(error.cause);
  return false;
}

export function listPermissionCatalog() {
  return API_PERMISSIONS.map((item) => ({ ...item }));
}

export async function listTokens(account: string, current = 1, pageSize = 10) {
  const where = { account };
  const [total, rows] = await Promise.all([
    prisma.apiToken.count({ where }),
    prisma.apiToken.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (current - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        name: true,
        prefix: true,
        permissions: true,
        createdAt: true,
        lastUsedAt: true,
      },
    }),
  ]);

  return {
    list: rows.map((row) => ({
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      permissions: normalizePermissions(row.permissions),
      createdAt: row.createdAt.toISOString(),
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    })),
    total,
  };
}

export async function createToken(account: string, name: string, permissions: string[]) {
  const allowed = normalizePermissions(permissions);
  if (allowed.length === 0) throw new TokenError("请选择权限", 400);
  const token = randomBytes(32).toString("hex");
  try {
    const row = await prisma.$transaction(async (tx) => {
      const count = await tx.apiToken.count({ where: { account } });
      if (count >= TOKEN_LIMIT) {
        throw new TokenError("令牌数量已达上限", 400);
      }
      return tx.apiToken.create({
        data: {
          account,
          name,
          token,
          tokenHash: hashApiToken(token),
          prefix: token.slice(0, 8),
          permissions: allowed,
        },
        select: {
          id: true,
          name: true,
          prefix: true,
          permissions: true,
          createdAt: true,
        },
      });
    });
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      permissions: normalizePermissions(row.permissions),
      token,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof TokenError) throw error;
    if (isNameConflict(error)) throw new TokenError("名称已存在", 409);
    throw error;
  }
}

/** 再次取出明文，供控制台复制。 */
export async function copyToken(account: string, id: string) {
  const row = await prisma.apiToken.findFirst({
    where: { id, account },
    select: { token: true },
  });
  if (!row) throw new TokenError("令牌不存在", 404);
  return { token: row.token };
}

export async function updateTokenPermissions(
  account: string,
  id: string,
  permissions: string[]
) {
  const allowed = normalizePermissions(permissions);
  if (allowed.length === 0) throw new TokenError("请选择权限", 400);
  const result = await prisma.apiToken.updateMany({
    where: { id, account },
    data: { permissions: allowed },
  });
  if (result.count === 0) throw new TokenError("令牌不存在", 404);
  return { permissions: allowed };
}

export async function deleteToken(account: string, id: string) {
  const result = await prisma.apiToken.deleteMany({ where: { id, account } });
  if (result.count === 0) throw new TokenError("令牌不存在", 404);
}

export type PatActor = {
  user: AuthUser;
  permissions: string[];
};

/** OpenAPI / MCP：只认访问令牌，并带上其 permissions。 */
export async function resolvePatActor(secret: string): Promise<PatActor | null> {
  if (!/^[a-f0-9]{64}$/i.test(secret)) return null;

  const row = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(secret) },
    select: { account: true, permissions: true },
  });
  if (!row) return null;

  const user = await prisma.user.findFirst({
    where: { account: row.account, status: "ACTIVE" },
  });
  if (!user) return null;

  return {
    user: toAuthUser(user),
    permissions: normalizePermissions(row.permissions),
  };
}

export function noteApiTokenUse(secret: string) {
  void prisma.apiToken
    .updateMany({
      where: { tokenHash: hashApiToken(secret) },
      data: { lastUsedAt: new Date() },
    })
    .catch(() => undefined);
}
