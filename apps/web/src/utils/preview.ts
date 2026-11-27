import { getPreviewKind, type PreviewKind } from "@file-manage/shared";
import { getClientToken } from "@/services/trpc/token";

export type { PreviewKind };

export function canPreview(name: string, contentType?: string | null): boolean {
  return getPreviewKind(name, contentType) !== null;
}

export function previewKindOf(name: string, contentType?: string | null): PreviewKind | null {
  return getPreviewKind(name, contentType);
}

/** 带鉴权下载文件内容，返回 Blob（调用方负责 revoke）。 */
export async function fetchFileBlob(fileId: string): Promise<Blob> {
  const token = getClientToken();
  const response = await fetch(`/api/files/${fileId}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    let message = "下载失败";
    try {
      const body = (await response.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return response.blob();
}
