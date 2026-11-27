/**
 * 环境变量回退加载：dotenv 默认只读当前工作目录的 .env，
 * 而 `pnpm dev` 的工作目录是 apps/server，仓库根的 .env 读不到。
 * 这里按「包目录 -> 仓库根」的顺序补齐，已存在的变量不会被覆盖。
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";

const here = dirname(fileURLToPath(import.meta.url));

for (const candidate of [resolve(here, "../../.env"), resolve(here, "../../../../.env")]) {
  if (existsSync(candidate)) {
    loadEnv({ path: candidate });
  }
}
