import "dotenv/config";
import "./config/load-env.js";
import { config } from "./config/env.js";
import { ensureAdminFromEnv } from "./modules/auth/ensure-admin.js";
import { buildServer } from "./server.js";

async function main() {
  await ensureAdminFromEnv();

  const app = await buildServer();
  try {
    await app.listen({ port: config.port, host: config.host });
    console.log(`file-manage server listening on http://${config.host}:${config.port}`);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

void main();
