import { getClientToken } from "@/services/trpc/token";

export type PreviewLink = {
  token: string;
};

/** 为单个文件签发永久嵌入预览链接。调用方须已登录或持有授权令牌。 */
export async function createPreviewLink(fileId: string): Promise<PreviewLink> {
  const token = getClientToken();
  const response = await fetch(`/api/files/${fileId}/preview-link`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  const body = (await response.json().catch(() => ({}))) as Partial<PreviewLink> & {
    message?: string;
  };
  if (!response.ok || !body.token) {
    throw new Error(body.message || "生成预览链接失败");
  }
  return { token: body.token };
}

/** 拼出可复制给第三方的 iframe 地址。 */
export function previewEmbedUrl(token: string): string {
  return `${window.location.origin}/embed/${encodeURIComponent(token)}`;
}
