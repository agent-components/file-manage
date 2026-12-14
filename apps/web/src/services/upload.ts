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

/** 按原始字节上传。浏览器直接发送 File，不先读成 base64。可用 signal 取消，并用 onProgress 汇报进度。 */
export function uploadFileContent(input: {
  path: string;
  filename: string;
  file: File;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (input.signal?.aborted) {
      reject(new DOMException("上传已取消", "AbortError"));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadContentPath({
      path: input.path,
      filename: input.filename,
      contentType: input.file.type,
    }));
    const token = getClientToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) input.onProgress?.(event.loaded, event.total);
    };

    const onAbort = () => xhr.abort();
    input.signal?.addEventListener("abort", onAbort);

    const finish = (error?: Error) => {
      input.signal?.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        finish();
        return;
      }
      let message = "上传失败";
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string };
        if (body.message) message = body.message;
      } catch {
        // 非 JSON 错误体沿用默认文案
      }
      finish(new Error(message));
    };
    xhr.onerror = () => finish(new Error("上传失败"));
    xhr.onabort = () => finish(new DOMException("上传已取消", "AbortError"));
    xhr.send(input.file);
  });
}
