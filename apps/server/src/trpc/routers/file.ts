import { z } from "zod";
import { protectedProcedure, router } from "../trpc.js";
import {
  createFolder,
  deleteFile,
  deleteManyFiles,
  listChildren,
  renameFile,
  storageUsage,
} from "../../modules/files/file.service.js";

export const fileRouter = router({
  /** 列出某个目录下的直接子项 */
  list: protectedProcedure
    .input(z.object({ path: z.string().optional() }))
    .query(({ ctx, input }) => listChildren(ctx.user.id, input.path ?? "")),

  /** 未删除文件占用的存储 */
  usage: protectedProcedure.query(({ ctx }) => storageUsage(ctx.user.id)),

  /** 新建目录 */
  createFolder: protectedProcedure
    .input(z.object({ path: z.string().optional(), name: z.string() }))
    .mutation(({ ctx, input }) => createFolder(ctx.user.id, input.path ?? "", input.name)),

  /** 重命名 */
  rename: protectedProcedure
    .input(z.object({ id: z.string(), name: z.string() }))
    .mutation(({ ctx, input }) => renameFile(ctx.user.id, input.id, input.name)),

  /** 删除 */
  deleteOne: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await deleteFile(ctx.user.id, input.id);
      return { ok: true };
    }),

  /** 批量删除 */
  deleteMany: protectedProcedure
    .input(z.object({ ids: z.array(z.string()).min(1).max(500) }))
    .mutation(({ ctx, input }) => deleteManyFiles(ctx.user.id, input.ids)),
});
