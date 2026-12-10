import { z } from "zod";
import { isOAuthScope } from "./scopes.js";

const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export const oauthClientIdInputSchema = z.object({
  id: z.string().min(1),
});

export const upsertOAuthClientInputSchema = z.object({
  id: z.string().min(1).optional(),
  clientId: z
    .string()
    .trim()
    .min(1, "请输入 client_id")
    .max(64, "client_id 过长")
    .regex(CLIENT_ID_PATTERN, "client_id 只能包含字母、数字、点、下划线和短横线"),
  name: z.string().trim().min(1, "请输入名称").max(64, "名称过长"),
  description: z.string().trim().max(200, "描述过长").nullable().optional(),
  logoUrl: z
    .string()
    .trim()
    .max(500, "图标地址过长")
    .nullable()
    .optional()
    .refine((value) => !value || isHttpUrl(value), "图标地址必须是 http(s) URL"),
  redirectUris: z
    .array(z.string().trim().min(1))
    .min(1, "请至少填写一个回调地址")
    .max(20, "回调地址过多")
    .refine((items) => items.every(isHttpUrl), "回调地址必须是合法的 http(s) 地址"),
  allowedScopes: z
    .array(z.string())
    .min(1, "请至少选择一个授权范围")
    .refine((items) => items.every(isOAuthScope), "授权范围无效"),
  isPublic: z.boolean(),
  enabled: z.boolean(),
});

export type UpsertOAuthClientInput = z.infer<typeof upsertOAuthClientInputSchema>;
