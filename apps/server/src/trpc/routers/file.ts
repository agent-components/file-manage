import { z } from "zod";
import { protectedProcedure, router } from "../trpc.js";
import {
  createFolder,
  listChildren,
  listTrash,
  moveManyToTrash,
  moveToTrash,
  purgeFile,
  renameFile,
  restoreFile,
  uploadFile,
} from "../../modules/files/file.service.js";

export const fileRouter = router({
  /** 列出某个目录下的直接子项 */
  list: protectedProcedure
    .input(z.object({ path: z.string().optional() }))
    .query(({ ctx, input }) => listChildren(ctx.user.id, input.path ?? "")),

  /** 列出回收站 */
  trash: protectedProcedure.query(({ ctx }) => listTrash(ctx.user.id)),

  /** 新建目录 */
  createFolder: protectedProcedure
    .input(z.object({ path: z.string().optional(), name: z.string() }))
    .mutation(({ ctx, input }) => createFolder(ctx.user.id, input.path ?? "", input.name)),

  /** 上传文件（base64） */
  uploadBase64: protectedProcedure
    .input(
      z.object({
        path: z.string().optional(),
        filename: z.string(),
        contentType: z.string().optional(),
        base64: z.string(),
      })
    )
    .mutation(({ ctx, input }) => {
      const buffer = Buffer.from(input.base64, "base64");
      return uploadFile(
        ctx.user.id,
        input.path ?? "",
        input.filename,
        buffer,
        input.contentType
      );
    }),

  /** 重命名 */
  rename: protectedProcedure
    .input(z.object({ id: z.string(), name: z.string() }))
    .mutation(({ ctx, input }) => renameFile(ctx.user.id, input.id, input.name)),

  /** 移入回收站 */
  trashOne: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => moveToTrash(ctx.user.id, input.id)),

  /** 批量移入回收站 */
  trashMany: protectedProcedure
    .input(z.object({ ids: z.array(z.string()).min(1).max(500) }))
    .mutation(({ ctx, input }) => moveManyToTrash(ctx.user.id, input.ids)),

  /** 从回收站恢复 */
  restore: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => restoreFile(ctx.user.id, input.id)),

  /** 彻底删除 */
  purge: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await purgeFile(ctx.user.id, input.id);
      return { ok: true };
    }),
});
