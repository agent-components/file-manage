"use client";

import { useId } from "react";

/**
 * macOS 风格的彩色文档 / 文件夹图标。
 *
 * 参考 iCloud Drive 的呈现：文件夹是蓝色渐变，文档是带折角的白纸 +
 * 底部彩色扩展名标签，不同文件类型用不同颜色区分。
 */

type IconSize = number;

type DocStyle = {
  /** 标签底色 */
  color: string;
  /** 标签文字（扩展名） */
  label: string;
};

const DOC_STYLES: Record<string, DocStyle> = {
  pdf: { color: "#e8453c", label: "PDF" },
  doc: { color: "#2b579a", label: "DOC" },
  docx: { color: "#2b579a", label: "DOC" },
  rtf: { color: "#2b579a", label: "RTF" },
  pages: { color: "#e8a33d", label: "PAGES" },
  xls: { color: "#217346", label: "XLS" },
  xlsx: { color: "#217346", label: "XLS" },
  numbers: { color: "#217346", label: "NUM" },
  ppt: { color: "#d24726", label: "PPT" },
  pptx: { color: "#d24726", label: "PPT" },
  key: { color: "#d24726", label: "KEY" },
  txt: { color: "#8e8e93", label: "TXT" },
  md: { color: "#8e8e93", label: "MD" },
  log: { color: "#8e8e93", label: "LOG" },
  rtf2: { color: "#8e8e93", label: "RTF" },
  zip: { color: "#a2845e", label: "ZIP" },
  rar: { color: "#a2845e", label: "RAR" },
  "7z": { color: "#a2845e", label: "7Z" },
  tar: { color: "#a2845e", label: "TAR" },
  gz: { color: "#a2845e", label: "GZ" },
  csv: { color: "#1d9a6c", label: "CSV" },
  json: { color: "#1d9a6c", label: "JSON" },
  js: { color: "#cbcb41", label: "JS" },
  jsx: { color: "#61dafb", label: "JSX" },
  ts: { color: "#3178c6", label: "TS" },
  tsx: { color: "#3178c6", label: "TSX" },
  py: { color: "#3572a5", label: "PY" },
  java: { color: "#b07219", label: "JAVA" },
  go: { color: "#00add8", label: "GO" },
  rs: { color: "#dea584", label: "RS" },
  c: { color: "#5c9ad6", label: "C" },
  cpp: { color: "#5c9ad6", label: "C++" },
  sh: { color: "#4eaa25", label: "SH" },
  yml: { color: "#8e8e93", label: "YML" },
  yaml: { color: "#8e8e93", label: "YML" },
  xml: { color: "#8e8e93", label: "XML" },
  html: { color: "#e44d26", label: "HTML" },
  css: { color: "#2965f1", label: "CSS" },
  scss: { color: "#c6538c", label: "SCSS" },
  less: { color: "#1d4ed8", label: "LESS" },
  sql: { color: "#e38c00", label: "SQL" },
  db: { color: "#e38c00", label: "DB" },
  epub: { color: "#7d5bbe", label: "EPUB" },
  iso: { color: "#8e8e93", label: "ISO" },
  dmg: { color: "#5c6bc0", label: "DMG" },
  exe: { color: "#5c6bc0", label: "EXE" },
  // 设计类
  sketch: { color: "#f2a33c", label: "SK" },
  fig: { color: "#a259ff", label: "FIG" },
  psd: { color: "#31a8ff", label: "PSD" },
  ai: { color: "#ff9a00", label: "AI" },
  figma: { color: "#a259ff", label: "FIG" },
};

/** 图片 / 音频 / 视频单独画，不用标签样式。 */
const IMAGE_EXT = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "bmp",
  "heic",
  "avif",
  "tiff",
  "ico",
]);

const AUDIO_EXT = new Set(["mp3", "wav", "aac", "flac", "m4a", "ogg", "aiff"]);

const VIDEO_EXT = new Set(["mp4", "mov", "avi", "mkv", "webm", "m4v", "wmv"]);

export function extensionOf(name: string): string {
  const base = name.split("/").pop() ?? name;
  const index = base.lastIndexOf(".");
  if (index <= 0 || index === base.length - 1) return "";
  return base.slice(index + 1).toLowerCase();
}

/** 蓝色 macOS 文件夹。 */
export function FolderIcon({ size = 40 }: { size?: IconSize }) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 56"
      fill="none"
      role="img"
      aria-label="文件夹"
    >
      <defs>
        <linearGradient id={`fl${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7FD4FF" />
          <stop offset="1" stopColor="#3FA9F5" />
        </linearGradient>
        <linearGradient id={`fb${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6FCCFB" />
          <stop offset="1" stopColor="#2E97E4" />
        </linearGradient>
      </defs>
      {/* 后层：文件夹背板 */}
      <path
        d="M3 12a5 5 0 0 1 5-5h13.6a5 5 0 0 1 3.6 1.6L29 13h27a5 5 0 0 1 5 5v28a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V12Z"
        fill={`url(#fb${gid})`}
      />
      {/* 前层：可展开的盖子 */}
      <path
        d="M3 20a5 5 0 0 1 5-5h48a5 5 0 0 1 4.7 6.7l-4.4 19A5 5 0 0 1 51.6 44H8a5 5 0 0 1-5-5V20Z"
        fill={`url(#fl${gid})`}
      />
      <path
        d="M3 20a5 5 0 0 1 5-5h48a5 5 0 0 1 4.7 6.7l-.6 2.6a5 5 0 0 0-4.6-4.3H3V20Z"
        fill="#ffffff"
        fillOpacity="0.22"
      />
    </svg>
  );
}

/** 图片图标：带山与太阳的缩略图。 */
function ImageIcon({ size }: { size: IconSize }) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 80" fill="none" role="img">
      <defs>
        <linearGradient id={`im${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#eef0f3" />
        </linearGradient>
      </defs>
      <path
        d="M6 2h30l20 20v52a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z"
        fill={`url(#im${gid})`}
        stroke="#d3d6db"
      />
      <path d="M36 2l20 20H40a4 4 0 0 1-4-4V2Z" fill="#dfe3e8" stroke="#d3d6db" />
      <rect x="8" y="30" width="46" height="34" rx="3" fill="#5AC8FA" />
      <circle cx="22" cy="42" r="5" fill="#FFD60A" />
      <path d="M8 58l13-14 9 9 8-8 16 17v2H8v-6Z" fill="#34C759" />
      <path d="M8 58l13-14 9 9 8-8 16 17v2H8v-6Z" fill="#0a7d3e" fillOpacity="0.18" />
    </svg>
  );
}

/** 音频图标：音符。 */
function AudioIcon({ size }: { size: IconSize }) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 80" fill="none" role="img">
      <defs>
        <linearGradient id={`au${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#eef0f3" />
        </linearGradient>
      </defs>
      <path
        d="M6 2h30l20 20v52a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z"
        fill={`url(#au${gid})`}
        stroke="#d3d6db"
      />
      <path d="M36 2l20 20H40a4 4 0 0 1-4-4V2Z" fill="#dfe3e8" stroke="#d3d6db" />
      <path d="M42 26v28.2a9 9 0 1 1-5-7.9V34l16-4v20.2a9 9 0 1 1-5-7.9V25l-6 1Z" fill="#FF2D55" />
    </svg>
  );
}

/** 视频图标：胶片。 */
function VideoIcon({ size }: { size: IconSize }) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 80" fill="none" role="img">
      <defs>
        <linearGradient id={`vi${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#eef0f3" />
        </linearGradient>
      </defs>
      <path
        d="M6 2h30l20 20v52a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z"
        fill={`url(#vi${gid})`}
        stroke="#d3d6db"
      />
      <path d="M36 2l20 20H40a4 4 0 0 1-4-4V2Z" fill="#dfe3e8" stroke="#d3d6db" />
      <rect x="8" y="32" width="48" height="32" rx="4" fill="#5E5CE6" />
      <path d="M26 40l14 8-14 8V40Z" fill="#ffffff" />
      <g fill="#ffffff" fillOpacity="0.55">
        <rect x="10" y="34" width="4" height="4" rx="1" />
        <rect x="16" y="34" width="4" height="4" rx="1" />
        <rect x="50" y="34" width="4" height="4" rx="1" />
        <rect x="44" y="34" width="4" height="4" rx="1" />
        <rect x="10" y="58" width="4" height="4" rx="1" />
        <rect x="16" y="58" width="4" height="4" rx="1" />
        <rect x="50" y="58" width="4" height="4" rx="1" />
        <rect x="44" y="58" width="4" height="4" rx="1" />
      </g>
    </svg>
  );
}

/**
 * Finder 图标视图风格：圆角白纸 + 正文线条预览。
 * 外层灰色圆角底由 CSS（.file-cell-icon）提供，贴近 macOS 缩略图容器。
 */
function DocumentIcon({
  size,
  color,
  label,
}: {
  size: IconSize;
  color: string;
  label: string;
}) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 48 60" fill="none" role="img">
      <defs>
        <filter id={`ds${gid}`} x="-20%" y="-10%" width="140%" height="140%">
          <feDropShadow dx="0" dy="0.8" stdDeviation="0.8" floodOpacity="0.12" />
        </filter>
      </defs>
      <rect
        x="4"
        y="2"
        width="40"
        height="56"
        rx="5"
        fill="#ffffff"
        stroke="#d8d8de"
        strokeWidth="0.75"
        filter={`url(#ds${gid})`}
      />
      {/* 模拟正文预览行 */}
      <g fill="#c5c5ca">
        <rect x="11" y="12" width="26" height="2.2" rx="1.1" />
        <rect x="11" y="18" width="22" height="2.2" rx="1.1" />
        <rect x="11" y="24" width="24" height="2.2" rx="1.1" />
        <rect x="11" y="30" width="18" height="2.2" rx="1.1" />
        <rect x="11" y="36" width="21" height="2.2" rx="1.1" />
      </g>
      {/* 底部小扩展名条，不抢缩略图主体 */}
      <rect x="11" y="44" width="26" height="8" rx="2" fill={color} />
      <text
        x="24"
        y="50"
        textAnchor="middle"
        dominantBaseline="middle"
        fontFamily="-apple-system, 'SF Pro Text', 'PingFang SC', sans-serif"
        fontSize="6.5"
        fontWeight="700"
        fill="#ffffff"
        letterSpacing="0.3"
      >
        {label}
      </text>
    </svg>
  );
}

/**
 * 根据文件名与类型渲染图标。
 *
 * @param name 文件名（用于判断扩展名）
 * @param kind folder | file
 */
export function FileTypeGlyph({
  name,
  kind,
  size = 40,
}: {
  name: string;
  kind: "folder" | "file";
  size?: IconSize;
}) {
  if (kind === "folder") return <FolderIcon size={size} />;

  const ext = extensionOf(name);
  if (IMAGE_EXT.has(ext)) return <ImageIcon size={size} />;
  if (AUDIO_EXT.has(ext)) return <AudioIcon size={size} />;
  if (VIDEO_EXT.has(ext)) return <VideoIcon size={size} />;

  const style = DOC_STYLES[ext] ?? { color: "#8e8e93", label: ext ? ext.toUpperCase() : "FILE" };
  // 标签最多 4 个字符；超长的扩展名（如 sketch、jpeg）按需缩写
  let label = style.label;
  if (label.length > 4) label = label.slice(0, 4);
  return <DocumentIcon size={size} color={style.color} label={label} />;
}

/** 回收站里已删除文件的图标：红色垃圾桶。 */
export function DeletedFileGlyph({ size = 40 }: { size?: IconSize }) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 80" fill="none" role="img">
      <defs>
        <linearGradient id={`dl${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#eceef1" />
        </linearGradient>
      </defs>
      <path
        d="M6 2h30l20 20v52a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z"
        fill={`url(#dl${gid})`}
        stroke="#d3d6db"
      />
      <path d="M36 2l20 20H40a4 4 0 0 1-4-4V2Z" fill="#dfe3e8" stroke="#d3d6db" />
      <g fill="#ff3b30">
        <rect x="22" y="32" width="20" height="28" rx="3" />
        <rect x="18" y="27" width="28" height="5" rx="2.5" />
        <rect x="28" y="24" width="8" height="4" rx="2" />
      </g>
    </svg>
  );
}
