/** 常见扩展名 -> MIME 类型 */
const MIME_BY_EXT: Record<string, string> = {
  txt: "text/plain",
  log: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  json: "application/json",
  xml: "application/xml",
  csv: "text/csv",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  scss: "text/x-scss",
  less: "text/x-less",
  js: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  jsx: "text/jsx",
  ts: "text/typescript",
  tsx: "text/tsx",
  vue: "text/x-vue",
  php: "application/x-httpd-php",
  py: "text/x-python",
  rb: "text/x-ruby",
  go: "text/x-go",
  rs: "text/x-rust",
  java: "text/x-java-source",
  c: "text/x-c",
  h: "text/x-c",
  cpp: "text/x-c++",
  hpp: "text/x-c++",
  cs: "text/x-csharp",
  sh: "application/x-sh",
  bash: "application/x-sh",
  zsh: "application/x-sh",
  fish: "application/x-sh",
  ps1: "application/x-powershell",
  bat: "application/x-bat",
  cmd: "application/x-bat",
  sql: "application/sql",
  yml: "text/yaml",
  yaml: "text/yaml",
  toml: "application/toml",
  ini: "text/plain",
  conf: "text/plain",
  env: "text/plain",
  gitignore: "text/plain",
  dockerfile: "text/plain",
  pdf: "application/pdf",
  zip: "application/zip",
  tar: "application/x-tar",
  gz: "application/gzip",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** 取文件扩展名（小写，不含点）。 */
export function fileExtension(name: string): string {
  const base = name.split("/").pop() ?? name;
  const index = base.lastIndexOf(".");
  if (index <= 0 || index === base.length - 1) return "";
  return base.slice(index + 1).toLowerCase();
}

/** 根据文件名推断 MIME 类型，无法识别时回退二进制流。 */
export function guessContentType(name: string): string {
  return MIME_BY_EXT[fileExtension(name)] ?? "application/octet-stream";
}

/** 根据 MIME 类型判断是否为纯文本（可在线预览）。 */
export function isTextualContentType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  const mime = contentType.toLowerCase();
  return (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    mime === "application/javascript" ||
    mime === "application/typescript" ||
    mime === "application/sql" ||
    mime === "application/toml" ||
    mime === "application/x-sh" ||
    mime === "application/x-httpd-php" ||
    mime === "application/x-powershell" ||
    mime === "application/x-bat" ||
    mime.endsWith("+json") ||
    mime.endsWith("+xml")
  );
}

/** 浏览器内可预览的类型：markdown / HTML / 纯文本 / 表格 / Word / 图片 / PDF / 视频 */
export type PreviewKind =
  | "markdown"
  | "html"
  | "text"
  | "spreadsheet"
  | "docx"
  | "image"
  | "pdf"
  | "video";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"]);

/** 浏览器 <video> 可直接解码的容器。mkv / avi / wmv 需要转码，不在此列。 */
const VIDEO_EXTS = new Set(["mp4", "m4v", "webm", "mov", "ogv"]);

const VIDEO_MIMES = new Set(["video/mp4", "video/webm", "video/ogg", "video/quicktime"]);

const SPREADSHEET_EXTS = new Set(["xlsx", "xls", "xlsm", "xlsb"]);

/** OOXML Word（.docx）；旧版 .doc 也归入此类，由前端给出不支持提示 */
const DOCX_EXTS = new Set(["docx", "doc"]);

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const HTML_EXTS = new Set(["html", "htm"]);

/** 以源码/纯文本方式预览的扩展名（不含 markdown 与 html） */
const TEXT_EXTS = new Set([
  "txt",
  "log",
  "json",
  "xml",
  "csv",
  "css",
  "scss",
  "less",
  "js",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "tsx",
  "vue",
  "php",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "sh",
  "bash",
  "zsh",
  "fish",
  "ps1",
  "bat",
  "cmd",
  "sql",
  "yml",
  "yaml",
  "toml",
  "ini",
  "conf",
  "env",
  "gitignore",
  "dockerfile",
]);

/** 根据文件名与 MIME 推断预览类型；不支持时返回 null。 */
export function getPreviewKind(name: string, contentType?: string | null): PreviewKind | null {
  const ext = fileExtension(name);
  const base = (name.split("/").pop() ?? name).toLowerCase();
  const mime = (contentType || "").toLowerCase();

  if (ext === "md" || ext === "markdown" || mime === "text/markdown") return "markdown";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (IMAGE_EXTS.has(ext) || mime.startsWith("image/")) return "image";
  if (VIDEO_EXTS.has(ext) || VIDEO_MIMES.has(mime)) return "video";
  if (
    SPREADSHEET_EXTS.has(ext) ||
    mime.includes("spreadsheet") ||
    mime === "application/vnd.ms-excel"
  ) {
    return "spreadsheet";
  }
  if (DOCX_EXTS.has(ext) || mime === DOCX_MIME || mime === "application/msword") {
    return "docx";
  }
  if (HTML_EXTS.has(ext) || mime === "text/html" || mime === "application/xhtml+xml") {
    return "html";
  }
  if (
    TEXT_EXTS.has(ext) ||
    base === "dockerfile" ||
    base === ".gitignore" ||
    base === ".env" ||
    isTextualContentType(mime)
  ) {
    return "text";
  }
  return null;
}

/** 把字节数格式化为可读文案。 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[index]}`;
}
