#!/bin/sh
set -eu

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is not set"
  exit 1
fi

PRISMA_DIR="/app/packages/prisma"
if [ -x /app/node_modules/.bin/prisma ]; then
  PRISMA_BIN=/app/node_modules/.bin/prisma
elif [ -x /app/node_modules/.pnpm/node_modules/.bin/prisma ]; then
  PRISMA_BIN=/app/node_modules/.pnpm/node_modules/.bin/prisma
else
  echo "prisma CLI not found"
  exit 1
fi

echo "等待数据库并同步表结构"
attempt=1
while true; do
  log=$(mktemp)
  if (
    cd "$PRISMA_DIR"
    "$PRISMA_BIN" db push
  ) >"$log" 2>&1; then
    cat "$log"
    rm -f "$log"
    break
  fi
  cat "$log"
  if grep -Eq 'P1001|P1017|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|Can'"'"'t reach database server|Server has closed the connection' "$log"; then
    rm -f "$log"
    if [ "$attempt" -ge 60 ]; then
      echo "数据库在 3 分钟内未就绪"
      exit 1
    fi
    echo "数据库未就绪，3 秒后重试 ($attempt/60)"
    attempt=$((attempt + 1))
    sleep 3
    continue
  fi
  rm -f "$log"
  echo "同步表结构失败"
  exit 1
done

echo "启动服务"
exec node /app/server/index.js
