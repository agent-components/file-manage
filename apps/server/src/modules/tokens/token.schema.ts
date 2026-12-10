import { z } from "zod";
import { isApiPermissionKey } from "./permissions.js";

export const listTokensInputSchema = z.object({
  current: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
});

export const createTokenInputSchema = z.object({
  name: z.string().trim().min(1, "请输入名称").max(64, "名称过长"),
  permissions: z
    .array(z.string())
    .min(1, "请选择权限")
    .refine((items) => items.every((item) => isApiPermissionKey(item)), "权限无效"),
});

export const tokenIdInputSchema = z.object({
  id: z.string().min(1),
});

export const updateTokenPermissionsInputSchema = tokenIdInputSchema.extend({
  permissions: createTokenInputSchema.shape.permissions,
});
