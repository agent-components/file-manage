import type { Readable } from "node:stream";
import type { FastifyReply, FastifyRequest } from "fastify";
import { openObjectStream } from "../../infra/storage.js";
import { CORS_HEADERS } from "./helpers.js";

/** 内联或附件下载头。文件名按 RFC 6266 同时给出 ASCII 回退与 UTF-8 编码。 */
export function contentDisposition(filename: string, inline: boolean): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(filename);
  return `${inline ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function readRangeHeader(req: FastifyRequest): string | undefined {
  const raw = req.headers.range;
  const value = Array.isArray(raw) ? raw[0] : raw;
  // 多段 Range 很少用于播放器，回完整内容更稳妥。
  if (!value || value.includes(",")) return undefined;
  return value;
}

/** 单段 bytes 范围。无法满足时返回 unsatisfiable；没有合法 Range 时返回 null。 */
export function parseSingleRange(
  header: string | undefined,
  size: number
): { start: number; end: number } | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return null;
  const startText = match[1] ?? "";
  const endText = match[2] ?? "";
  if (startText === "" && endText === "") return null;
  if (!Number.isFinite(size) || size <= 0) return null;

  if (startText === "") {
    const suffix = Number(endText);
    if (!Number.isInteger(suffix) || suffix <= 0) return "unsatisfiable";
    const start = Math.max(size - suffix, 0);
    return { start, end: size - 1 };
  }

  const start = Number(startText);
  if (!Number.isInteger(start) || start < 0 || start >= size) return "unsatisfiable";
  const requestedEnd = endText === "" ? size - 1 : Number(endText);
  if (!Number.isInteger(requestedEnd)) return "unsatisfiable";
  const end = Math.min(requestedEnd, size - 1);
  if (end < start) return "unsatisfiable";
  return { start, end };
}

/**
 * 把对象存储里的文件写回响应。
 * 带 Range 时返回 206，方便 video 边下边播、拖动进度时只取一段。
 */
export async function replyWithStoredObject(
  req: FastifyRequest,
  reply: FastifyReply,
  opts: {
    ownerId: string;
    storageKey: string;
    filename: string;
    contentType: string | null;
    size: number;
    inline: boolean;
  }
) {
  const total = opts.size;
  const hasSize = Number.isFinite(total) && total > 0;
  const parsed = hasSize ? parseSingleRange(readRangeHeader(req), total) : null;

  if (parsed === "unsatisfiable") {
    return reply
      .code(416)
      .headers(CORS_HEADERS)
      .header("Content-Range", `bytes */${total}`)
      .header("Accept-Ranges", "bytes")
      .send();
  }

  const object = await openObjectStream(
    opts.ownerId,
    opts.storageKey,
    parsed ? `bytes=${parsed.start}-${parsed.end}` : undefined
  );
  const length =
    object.contentLength ?? (parsed ? parsed.end - parsed.start + 1 : hasSize ? total : undefined);

  const res = reply
    .code(parsed ? 206 : 200)
    .headers(CORS_HEADERS)
    .header("Content-Type", opts.contentType || "application/octet-stream")
    .header("Content-Disposition", contentDisposition(opts.filename, opts.inline))
    .header("Accept-Ranges", "bytes")
    .header("Cache-Control", "private, no-store")
    .header("X-Content-Type-Options", "nosniff");

  if (length != null) res.header("Content-Length", String(length));
  if (parsed) {
    res.header(
      "Content-Range",
      object.contentRange || `bytes ${parsed.start}-${parsed.end}/${total}`
    );
  }

  return res.send(object.body as Readable);
}
