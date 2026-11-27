# file-manage 文件管理

参考 `skill-manage` 搭出的文件管理组件壳子：pnpm monorepo + Fastify/tRPC/Prisma 后端 + Vite/React 前端，支持接入宿主 Harness Admin 的 SSO。

## 目录结构

```
file-manage/
├── apps/
│   ├── server/          # Fastify + tRPC + Prisma
│   │   └── src/
│   │       ├── config/env.ts        # 运行时配置
│   │       ├── infra/               # prisma / s3 存储
│   │       ├── modules/
│   │       │   ├── auth/            # 账号密码 + 宿主 SSO
│   │       │   ├── files/           # 文件业务
│   │       │   └── harness/         # 宿主菜单 / 工具清单
│   │       ├── shared/              # tool-definitions 等
│   │       ├── http/                # Harness + REST（/api/files）
│   │       ├── mcp/                 # Streamable HTTP MCP（MCP_ENABLED）
│   │       └── trpc/                # tRPC 路由
│   └── web/             # Vite + React + antd
│       └── src/
│           ├── app/                 # App / AppShell / AuthGuard
│           ├── pages/               # 文件列表、回收站、登录
│           ├── components/          # 通用 UI（含接入 MCP 浮层）
│           ├── services/            # tRPC client / 鉴权
│           └── styles/
├── packages/
│   ├── shared/          # 前后端共享类型、常量、工具函数
│   └── prisma/          # schema 与生成的 client
└── .sealos/db/          # 容器启动时的建表脚本
```

## 快速开始

```bash
pnpm install

cp .env.example .env   # 填 DATABASE_URL / MINIO_* 等

pnpm db:generate       # 生成 Prisma client
pnpm db:push          # 推送数据库结构

pnpm dev               # 同时起 web(5174) + server(3002)
```

打开 http://localhost:5174 ，默认管理员账号 `admin` / `123456`（由 `.sealos/db/init.mjs` 播种，或用 `pnpm db:push` 之后手动插入）。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 并行启动 web 与 server |
| `pnpm dev:web` / `pnpm dev:server` | 单独启动 |
| `pnpm build` | 全量构建 |
| `pnpm typecheck` | 全量类型检查 |
| `pnpm test` | 前端单测（vitest） |
| `pnpm format` | prettier 格式化 |
| `pnpm --filter @file-manage/server migrate:buckets` | 单桶 → 每用户一桶的数据迁移 |
| `pnpm --filter @file-manage/server e2e:buckets` | 分桶与隔离的端到端验证 |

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

| 变量 | 说明 |
| --- | --- |
| `MINIO_ENDPOINT` | MinIO 地址，如 `http://minio:9000` |
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | 应用自身的凭据 |
| `MINIO_BUCKET_PREFIX` | 用户桶名前缀；不设置则回退到 `MINIO_BUCKET` |
| `MINIO_BUCKET` | 旧版单桶名，迁移脚本用它定位历史对象 |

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

- tRPC（`/trpc`）：`auth.*`（登录/登出/me/sso）、`file.*`（list/trash/createFolder/uploadBase64/rename/trashOne/restore/purge）
- Harness（公开、无需登录）：
  - `GET /api/harness/menus` → `{ menus }`
  - `GET /api/harness/tools` → `{ tools }`（name / description / method / path / inputSchema）
- REST（需 Bearer，与 tools 的 `path` 一致，前缀沿用已有 `/api/files`）：
  - `GET /api/files`、`GET /api/files/trash`
  - `POST /api/files`（上传 base64）、`POST /api/files/folders`
  - `GET /api/files/:id/download`、`PUT /api/files/:id`
  - `POST /api/files/:id/trash`、`POST /api/files/:id/restore`、`DELETE /api/files/:id`
- MCP（`MCP_ENABLED=1` 时注册）：`POST /mcp`（Streamable HTTP，无状态；`Authorization: Bearer <token>`）

工具清单定义在 `apps/server/src/shared/tool-definitions.ts`，Harness 与 MCP 共用。

## MCP

1. 在 `.env` 设 `MCP_ENABLED=1`（见 `.env.example`）。
2. 启动后 `POST http://localhost:3002/mcp`；本地 Vite 已代理 `/mcp` → server。
3. 登录后在用户菜单点「接入 MCP」，复制带 Bearer 的配置；server 名为 `file-manage`。
4. 也可设 `VITE_MCP_URL` 覆盖前端展示的 MCP 地址。

## 宿主接入

1. 在 Harness Admin 中注册组件，`componentId` 设为 `file-manage`（与 `HARNESS_COMPONENT_ID` 一致）。
2. 设置 `HARNESS_ORIGIN` 指向宿主地址，宿主会用一次性 `harness_sso` code 换取本组件会话。
3. 宿主可拉取 `GET /api/harness/menus` 与 `GET /api/harness/tools` 发现菜单与可调用 REST。
4. 前端被 iframe 嵌入时自动隐藏侧栏与标签页，只渲染内容区。

## 待办

- 目录树 / 面包屑的路径状态与 `parentId` 维护
- 文件夹内文件移动、批量操作
- 分页与搜索
