# 打镜像前先在宿主机执行：pnpm build:dist
# 宿主机只产出 JS/静态资源与 package 清单；生产依赖在镜像内按 Linux 安装。

FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@10.32.1 --activate

WORKDIR /app

COPY dist/ ./
COPY docker/entrypoint.sh /entrypoint.sh

RUN chmod +x /entrypoint.sh \
  && test -f server/index.js \
  && test -f public/index.html \
  && test -f packages/prisma/schema.prisma \
  && pnpm install --prod --frozen-lockfile \
  && (test -x node_modules/.bin/prisma || test -x node_modules/.pnpm/node_modules/.bin/prisma)

ENV NODE_ENV=production
ENV PORT=3002
EXPOSE 3002

ENTRYPOINT ["/entrypoint.sh"]
