import { z } from "zod";
import { protectedProcedure, publicProcedure, router } from "../trpc.js";
import { loginWithPassword, logoutSession } from "../../modules/auth/auth.service.js";

export const authRouter = router({
  /** 账号密码登录 */
  login: publicProcedure
    .input(
      z.object({
        account: z.string().trim().min(1, "请输入账号和密码"),
        password: z.string().min(1, "请输入账号和密码"),
      })
    )
    .mutation(({ input }) => loginWithPassword(input.account, input.password)),

  /** 当前登录用户 */
  me: protectedProcedure.query(({ ctx }) => ctx.user),

  /** 退出登录，清除会话 token */
  logout: protectedProcedure.mutation(({ ctx }) => logoutSession(ctx.headers)),
});
