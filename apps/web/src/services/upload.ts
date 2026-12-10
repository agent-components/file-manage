import { getClientToken } from "@/services/trpc/token";

/** 拼出流式上传地址。目录、文件名和 MIME 都在查询参数里。 */
export function uploadContentPath(input: {
  path: string;
  filename: string;
  contentType?: string;
}): string {
  const params = new URLSearchParams();
  if (input.path) params.set("path", input.path);
  params.set("filename", input.filename);
  if (input.contentType) params.set("contentType", input.contentType);
  return `/api/files/content?${params.toString()}`;
}

/** 按原始字节上传。浏览器直接发送 File，不先读成 base64。 */
export async function uploadFileContent(input: {
  path: string;
  filename: string;
  file: File;
}): Promise<void> {
  const token = getClientToken();
  const response = await fetch(uploadContentPath({
    path: input.path,
    filename: input.filename,
    contentType: input.file.type,
  }), {
    method: "PUT",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Content-Type": "application/octet-stream",
    },
    body: input.file,
  });

  if (response.ok) return;
  const body = (await response.json().catch(() => ({}))) as { message?: string };
  throw new Error(body.message || "上传失败");
}
