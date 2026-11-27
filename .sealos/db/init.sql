-- file-manage 库结构（与 packages/prisma/schema.prisma 对应）
-- 全部建在默认 schema（public），不单独建 schema。
-- 由容器启动脚本 init.mjs 在首次启动时执行；幂等：users 表已存在时跳过。

DO $do$ BEGIN
  CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'USER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$ BEGIN
  CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'RESIGNED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

DO $do$ BEGIN
  CREATE TYPE "FileKind" AS ENUM ('FOLDER', 'FILE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $do$;

CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "phone" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "token" TEXT,
    "tokenExpiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "email" TEXT,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "files" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "kind" "FileKind" NOT NULL DEFAULT 'FILE',
    "size" BIGINT NOT NULL DEFAULT 0,
    "contentType" TEXT,
    "storageKey" TEXT,
    "sha256" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "files_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_account_key" ON "users"("account");
CREATE UNIQUE INDEX "users_token_key" ON "users"("token");
CREATE UNIQUE INDEX "files_ownerId_path_key" ON "files"("ownerId", "path");
CREATE INDEX "files_ownerId_deletedAt_idx" ON "files"("ownerId", "deletedAt");
CREATE INDEX "files_ownerId_parentId_idx" ON "files"("ownerId", "parentId");

ALTER TABLE "files" ADD CONSTRAINT "files_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
