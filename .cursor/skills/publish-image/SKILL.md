---
name: publish-image
description: >-
  Build and push the file-manage production image to Aliyun Container
  Registry. Use when the user asks to 发布, 打镜像, 推送, push image, docker build,
  or publish-image for this repo.
---

# 发布镜像（构建 + 推阿里云）

覆盖：**先同步源码版本号** → `pnpm build:dist` → `docker build` → `docker push` 到阿里云 ACR。  
不包含 Sealos / K8s 部署，除非用户另开明确要求。

## 默认镜像坐标

与同系列仓库一致：

```text
registry.cn-hangzhou.aliyuncs.com/agent-components/file-manage:<PRODUCT_VERSION>
```

- Registry：`registry.cn-hangzhou.aliyuncs.com`
- Namespace：`agent-components`
- Repository：`file-manage`
- 用户若指定完整 ref 或其它 namespace，以用户为准。

## 流程

**必须按序**；打镜像前先更新源码版本，禁止用旧 `PRODUCT_VERSION` 直接 build。

### 0. 同步项目源码版本号（打镜像前必做）

唯一版本源：`apps/web/src/domains/product.ts` 的 `PRODUCT_VERSION`（`YYYYMMDD`）。

1. 读当前 `PRODUCT_VERSION`。
2. 确定本次发布版本：
   - 用户指定了日期 → 用用户的；
   - 否则用今天本地日期 `YYYYMMDD`。
3. **先改源码**：把 `PRODUCT_VERSION` 写成该日期并保存。
4. 若仓库其它展示/对外文案硬编码了旧日期版本，一并改到同一值（保持一致）。
5. 再进入构建；镜像 tag 必须等于刚写入的 `PRODUCT_VERSION`。

未完成步骤 0 不得执行 `build:dist` / `docker build`。

### 1–3. 构建并推送

```bash
TAG=$(node -e "const m=require('fs').readFileSync('apps/web/src/domains/product.ts','utf8').match(/PRODUCT_VERSION\\s*=\\s*\\\"(\\d{8})\\\"/); if(!m) process.exit(1); process.stdout.write(m[1])")
IMAGE=registry.cn-hangzhou.aliyuncs.com/agent-components/file-manage:$TAG

pnpm build:dist
docker build --platform linux/amd64 -t "$IMAGE" .
docker push "$IMAGE"
```

1. **`pnpm build:dist`**：组装 `dist/`（含已更新版本的前端产物）。
2. **`docker build`**：上下文仅 `dist/`（无宿主 `node_modules` / `.env`）与 `docker/entrypoint.sh`。
3. **`docker push`**：推 `$IMAGE`，回报完整地址。

## 平台

推阿里云 / 常见云主机默认：

```bash
--platform linux/amd64
```

仅当用户明确要 ARM64 时改用 `linux/arm64`。不要默认本机 Apple Silicon arch。

## Tag

镜像 tag **等于**已同步进源码的 `PRODUCT_VERSION`（`YYYYMMDD`）。  
先改源码，再打镜像；禁止只改 docker tag、不改项目版本。

### 禁用

- 跳过步骤 0、用过期 `PRODUCT_VERSION` 构建。
- `latest`、时分、semver、git sha。
- 源码版本与镜像 tag 不一致。
- 同名 tag 覆盖重推前未获用户确认。

### 发布后输出

必须回报：

```text
版本/Tag: 20261210
镜像: registry.cn-hangzhou.aliyuncs.com/agent-components/file-manage:20261210
平台: linux/amd64
```

## 登录与密钥

- 本机若已 `docker login registry.cn-hangzhou.aliyuncs.com`，直接 push。
- 未登录：让用户在终端自行登录（阿里云镜像仓库用户名 + 固定密码/临时密码）；**不要**把密码写进技能、仓库或聊天。
- 不要读取/打印 `~/.docker/config.json` 里的 auth 内容。

## 校验

```bash
docker image inspect "$IMAGE" --format '{{.Os}}/{{.Architecture}}'
# 期望：linux/amd64
docker push "$IMAGE"
```

## 禁止

- 不要跳过步骤 0（未同步源码 `PRODUCT_VERSION` 就 build / push）。
- 不要在 Dockerfile 里再跑整仓构建。
- 不要把宿主 `dist/node_modules` 或 `.env` 打进镜像。
- 不要扩展到 Sealos 部署 / kubectl，除非用户另说。
- 不要改 git config；未要求不要 commit。

## 快速失败

| 现象                                                                 | 处理                                                                         |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `dist` 缺 `server/index.js` / `public/index.html` / `pnpm-lock.yaml` | 重跑并修好 `pnpm build:dist`                                                 |
| push `unauthorized`                                                  | 用户本地重新 `docker login registry.cn-hangzhou.aliyuncs.com`                |
| 仓库不存在                                                           | 在 ACR 控制台创建 `agent-components/file-manage`，或改用用户指定的 namespace |
| 层全 CACHED 但要重装依赖                                             | `docker build --no-cache --platform linux/amd64 -t "$IMAGE" .`               |
