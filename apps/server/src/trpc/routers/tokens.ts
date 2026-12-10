import { TRPCError } from "@trpc/server";
import { protectedProcedure, router } from "../trpc.js";
import {
  createTokenInputSchema,
  listTokensInputSchema,
  tokenIdInputSchema,
  updateTokenPermissionsInputSchema,
} from "../../modules/tokens/token.schema.js";
import {
  TokenError,
  copyToken,
  createToken,
  deleteToken,
  listPermissionCatalog,
  listTokens,
  updateTokenPermissions,
} from "../../modules/tokens/token.service.js";

function rethrow(error: unknown): never {
  if (error instanceof TokenError) {
    throw new TRPCError({
      code:
        error.status === 404
          ? "NOT_FOUND"
          : error.status === 409
            ? "CONFLICT"
            : "BAD_REQUEST",
      message: error.message,
    });
  }
  throw error;
}

export const tokenRouter = router({
  catalog: protectedProcedure.query(() => listPermissionCatalog()),
  list: protectedProcedure.input(listTokensInputSchema.optional()).query(async ({ ctx, input }) => {
    try {
      return await listTokens(ctx.user.account, input?.current, input?.pageSize);
    } catch (error) {
      rethrow(error);
    }
  }),
  create: protectedProcedure.input(createTokenInputSchema).mutation(async ({ ctx, input }) => {
    try {
      return await createToken(ctx.user.account, input.name, input.permissions);
    } catch (error) {
      rethrow(error);
    }
  }),
  copy: protectedProcedure.input(tokenIdInputSchema).mutation(async ({ ctx, input }) => {
    try {
      return await copyToken(ctx.user.account, input.id);
    } catch (error) {
      rethrow(error);
    }
  }),
  updatePermissions: protectedProcedure
    .input(updateTokenPermissionsInputSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await updateTokenPermissions(ctx.user.account, input.id, input.permissions);
      } catch (error) {
        rethrow(error);
      }
    }),
  delete: protectedProcedure.input(tokenIdInputSchema).mutation(async ({ ctx, input }) => {
    try {
      await deleteToken(ctx.user.account, input.id);
      return { ok: true as const };
    } catch (error) {
      rethrow(error);
    }
  }),
});
