import { getClientToken } from "@/services/trpc/token";

export type PreviewLink = {
  token: string;
  expiresAt: string;
};

/** 为单个文件签发限时嵌入预览链接。 */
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
  return { token: body.token, expiresAt: body.expiresAt ?? "" };
}

/** 拼出可复制给第三方的 iframe 地址。 */
export function previewEmbedUrl(token: string): string {
  return `${window.location.origin}/embed/${encodeURIComponent(token)}`;
}
