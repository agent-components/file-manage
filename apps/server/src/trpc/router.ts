import { router } from "./trpc.js";
import { authRouter } from "./routers/auth.js";
import { fileRouter } from "./routers/file.js";
import { oauthClientRouter } from "./routers/oauth-client.js";
import { tokenRouter } from "./routers/tokens.js";

export { createContext } from "./trpc.js";

/**
 * 应用根路由。Web 端通过 `@file-manage/server/router` 引用这里的 `AppRouter` 类型。
 */
export const appRouter = router({
  auth: authRouter,
  file: fileRouter,
  oauthClients: oauthClientRouter,
  tokens: tokenRouter,
});

export type AppRouter = typeof appRouter;
