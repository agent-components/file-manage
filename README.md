# file-manage 文件管理

独立部署的文件管理应用：pnpm monorepo + Fastify/tRPC/Prisma 后端 + Vite/React 前端，支持 OAuth 与 MCP。

## 目录结构

```
file-manage/
├── apps/
│   ├── server/          # Fastify + tRPC + Prisma
│   │   └── src/
│   │       ├── config/env.ts        # 运行时配置
│   │       ├── infra/               # prisma / s3 存储
│   │       ├── modules/
│   │       │   ├── auth/            # 账号密码登录
│   │       │   ├── files/           # 文件业务
│   │       │   ├── oauth/           # OAuth 2.0 授权码 + PKCE
│   │       │   └── preview/         # 嵌入预览链接
│   │       ├── shared/              # tool-definitions / rest-tools 等
│   │       ├── http/                # REST + OpenAPI/MCP 文档
│   │       ├── mcp/                 # Streamable HTTP MCP
│   │       └── trpc/                # tRPC 路由
│   └── web/             # Vite + React + antd
│       └── src/
│           ├── app/                 # App / AppShell / AuthGuard
│           ├── pages/               # 文件列表、登录
│           ├── components/          # 通用 UI（含接入 MCP 浮层）
│           ├── services/            # tRPC client / 鉴权
│           └── styles/
├── packages/
│   ├── shared/          # 前后端共享类型、常量、工具函数
│   └── prisma/          # schema 与生成的 client
├── scripts/build.mjs    # 组装生产 dist/
├── docker/entrypoint.sh # 容器启动：db push → 起服务
└── Dockerfile
```

## 快速开始

```bash
pnpm install

cp .env.example .env   # 填 DATABASE_URL / MINIO_* 等

pnpm db:generate       # 生成 Prisma client
pnpm db:push          # 推送数据库结构

pnpm dev               # 同时起 web(8080) + server(3002)
```

打开 http://localhost:8080 。若 `.env` 配置了 `ADMIN_ACCOUNT` / `ADMIN_PASSWORD`，服务启动时会创建管理员（账号已存在则不改密码）。

## 常用命令

| 命令                                                | 说明                         |
| --------------------------------------------------- | ---------------------------- |
| `pnpm dev`                                          | 并行启动 web 与 server       |
| `pnpm dev:web` / `pnpm dev:server`                  | 单独启动                     |
| `pnpm build`                                        | 全量构建                     |
| `pnpm build:dist`                                   | 组装生产 `dist/`（打镜像前） |
| `pnpm typecheck`                                    | 全量类型检查                 |
| `pnpm test`                                         | 前端单测（vitest）           |
| `pnpm format`                                       | prettier 格式化              |
| `pnpm --filter @file-manage/server migrate:buckets` | 单桶 → 每用户一桶的数据迁移  |
| `pnpm --filter @file-manage/server e2e:buckets`     | 分桶与隔离的端到端验证       |

## 对象存储：每用户一桶 / 共享桶

两种模式，由 `MINIO_BUCKET` 决定：

- **默认（不设置 `MINIO_BUCKET`）**：每个用户惰性建一个桶，适合凭据具备 `CreateBucket` 权限的场景。
- **共享桶（设置 `MINIO_BUCKET`）**：所有用户共用一个桶，对象 key 仍以 `{ownerId}/` 前缀隔离。托管对象存储（如 Sealos 对象存储）通常只授予已有桶的读写权限，这时用这个模式。

下面按「每用户一桶」说明。文件存在 MinIO / S3 里，**每个用户独占一个桶**，桶名由用户 id 确定性推导：

```
<MINIO_BUCKET_PREFIX>-<用户 id 可读片段>-<用户 id 哈希前 16 位>
例：file-manage-u-alpha-45a01786aec84118
```

几个要点：

- **桶名确定性**：同一个用户永远解析到同一个桶，因此 `files.storageKey` 只需存对象 key，配合 `ownerId` 就能还原完整位置，数据库不需要新增 bucket 列。
- **惰性建桶**：用户第一次上传时才建桶，从没存过文件的用户不留下空桶。
- **哈希后缀**：slug 化会把大量 id 压成同一个值（如 `user-abc` 与 `user_abc`），靠哈希后缀保证桶名不撞。
- **保留 ownerId 前缀**：key 仍是 `{ownerId}/{path}`。桶已经隔离了，前缀在物理上冗余，但保留它能让历史 `storageKey` 继续有效，也为将来切回共享桶留退路。

相关环境变量：

| 变量                                    | 说明                                        |
| --------------------------------------- | ------------------------------------------- |
| `MINIO_ENDPOINT`                        | MinIO 地址，如 `http://minio:9000`          |
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | 应用自身的凭据                              |
| `MINIO_BUCKET_PREFIX`                   | 用户桶名前缀；不设置则回退到 `MINIO_BUCKET` |
| `MINIO_BUCKET`                          | 旧版单桶名，迁移脚本用它定位历史对象        |

### 从旧版单桶迁移

旧版是「单桶 + `{ownerId}/` 前缀」。用迁移脚本把对象搬到各自的桶：

```bash
# 先干跑看看会搬什么
MIGRATE_DRY_RUN=1 pnpm --filter @file-manage/server migrate:buckets

# 正式迁移（搬完清空旧桶，保留旧桶本身以便回滚）
pnpm --filter @file-manage/server migrate:buckets
```

`MIGRATE_KEEP_OLD=1` 可以搬完不清空旧桶。迁移以数据库里的 `files.storageKey` 为准，幂等可重跑。

### 验证脚本

需要可用的 MinIO 与已建表的 Postgres：

```bash
pnpm --filter @file-manage/server e2e:buckets   # 分桶、隔离、特殊字符文件名、删桶
pnpm --filter @file-manage/server e2e:migrate   # 单桶 → 每用户一桶的迁移
```

## 接口概览

- tRPC（`/trpc`）：`auth.*`（登录/登出/me）、`file.*`（文件业务）、`oauthClients.*`（管理员登记 OAuth 应用）
- 文档（公开、无需登录）：
  - `GET /api/openapi.json` OpenAPI 3.1
  - `GET /api/mcp.json` MCP 工具清单
  - `GET /api/llm.txt` 给模型看的入口说明
  - 控制台页面：`/docs`
- REST（需 Bearer，与 tools 的 `path` 一致，前缀沿用已有 `/api/files`）：
  - `GET /api/files`
  - `PUT /api/files/content`（流式上传原始字节）、`POST /api/files/folders`
  - `GET /api/files/:id/download`、`PUT /api/files/:id`
  - `DELETE /api/files/:id`
  - `POST /api/files/:id/preview-link`
- 嵌入预览（签发需授权；打开凭永久签名 token，不过期）：
  - `GET /api/embed/:token`、`GET /api/embed/:token/content`
  - 前端页：`/embed/:token`
- MCP：`POST /mcp`（Streamable HTTP，无状态，始终挂载）

登录会话可以调用全部 REST / MCP。OAuth 访问令牌（前缀 `fmo_`）按 scope 收紧：`files:read` 只能列出和下载；`files:write` 才能上传、改名、删除和签发预览链接。预览链接签发后不过期，打开 iframe 时不再校验 OAuth；删除文件后链接失效。`PREVIEW_LINK_SECRET` 可以不配，留空时用内置密钥签名；配了之后再更换，已发出的预览和传输链接都会失效。

工具清单定义在 `apps/server/src/shared/tool-definitions.ts`，OpenAPI 与 MCP 共用。

## OAuth 2.0

授权码 + PKCE（仅 S256），公开客户端，不使用 client secret。

| 端点                                          | 说明                                |
| --------------------------------------------- | ----------------------------------- |
| `GET /.well-known/oauth-authorization-server` | 发现文档                            |
| `GET /oauth/authorize`                        | 浏览器同意页                        |
| `POST /oauth/token`                           | 用授权码或 refresh token 换访问令牌 |
| `POST /oauth/revoke`                          | 撤销令牌（未知令牌也返回 200）      |
| `GET /oauth/userinfo`                         | 当前访问令牌对应的用户              |
| `GET /api/oauth/scopes`                       | 授权范围文案                        |
| `POST /api/oauth/consent`                     | 已登录用户同意或拒绝                |

管理员在侧栏「OAuth 应用」登记 `client_id`、回调地址和允许的 scope。访问令牌默认 7 天，刷新令牌默认 30 天并在使用时轮换；授权码重复使用会使整次授权失效。

issuer / 文档里的绝对地址按请求的 `Host` / `X-Forwarded-*` 推导，无需配置 `APP_BASE_URL`。本地 Vite 已把 `x-forwarded-host` 设成浏览器源，并把 `/oauth/token`、`/mcp` 等代理到 server。改完表结构后执行 `pnpm db:push`。

## MCP

1. 启动后 `POST /mcp` 始终可用；本地 Vite 已代理 `/mcp` → server。
2. 登录后在用户菜单点「接入 MCP」，复制带 Bearer 的配置；server 名为 `file-manage`。
3. 也可设 `VITE_MCP_URL` 覆盖前端展示的 MCP 地址。
4. 请求头 `X-File-Root` 会让调用方把该目录当成根。中文目录按路径段百分号编码、斜杠保留。工具说明和返回路径都不会带出实际前缀，目录外的文件表现为不存在。接入浮层里可以直接填写。

## 生产镜像

生产依赖在容器内按 Linux 安装。先在宿主机组装产物与 lockfile：

```bash
pnpm build:dist
docker build -t file-manage .
```

`dist/` 含编译结果和 `pnpm-lock.yaml`，不含 `node_modules`。镜像构建时执行 `pnpm install --prod --frozen-lockfile`。

容器启动时会等待 Postgres 就绪并执行 `prisma db push`，再启动服务（默认端口 `3002`）。需要至少配置：

| 变量                               | 说明                     |
| ---------------------------------- | ------------------------ |
| `DATABASE_URL`                     | Postgres 连接串（必填）  |
| `ADMIN_ACCOUNT` / `ADMIN_PASSWORD` | 可选；首次启动创建管理员 |
| `MINIO_*`                          | 对象存储                 |
| `PREVIEW_LINK_SECRET`              | 可选；留空使用内置密钥   |

示例：

```bash
docker run --rm -p 3002:3002 \
  -e DATABASE_URL='postgresql://...' \
  -e ADMIN_ACCOUNT=admin \
  -e ADMIN_PASSWORD=123456 \
  -e MINIO_ENDPOINT=... \
  -e MINIO_ACCESS_KEY=... \
  -e MINIO_SECRET_KEY=... \
  -e MINIO_BUCKET=... \
  file-manage
```

## 待办

- 目录树 / 面包屑的路径状态与 `parentId` 维护
- 文件夹内文件移动、批量操作
- 分页与搜索
