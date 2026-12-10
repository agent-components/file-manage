import { useId } from "react";

type FilesLogoProps = {
  size?: number;
  className?: string;
};

/** 文件管理品牌标记：文件夹 + 文档 */
export function FilesLogo({ size = 28, className }: FilesLogoProps) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden
      className={className}
      style={{ display: "block", borderRadius: Math.round(size * 0.28) }}
    >
      <defs>
        <linearGradient id={`lg${gid}`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#5FB4FF" />
          <stop offset="0.55" stopColor="#1B84F0" />
          <stop offset="1" stopColor="#0063CE" />
        </linearGradient>
        <linearGradient id={`lf${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#E7F1FF" />
        </linearGradient>
      </defs>

      <rect width="32" height="32" rx="9" fill={`url(#lg${gid})`} />
      <path d="M0 25 32 7V0H0Z" fill="#FFFFFF" fillOpacity="0.07" />
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="8.5"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.2"
      />

      {/* 后层文档：露出纸角，暗示“文件” */}
      <rect
        x="14"
        y="7.2"
        width="10.6"
        height="13.6"
        rx="2.4"
        fill="#FFFFFF"
        fillOpacity="0.4"
        transform="rotate(8 19.3 14)"
      />

      {/* 前层文件夹 */}
      <path
        d="M5.8 13.1c0-1.35 1.09-2.45 2.44-2.45h4.03l1.96 1.96h7.33c1.35 0 2.44 1.1 2.44 2.45v7.99c0 1.35-1.09 2.44-2.44 2.44H8.24a2.44 2.44 0 0 1-2.44-2.44V13.1Z"
        fill={`url(#lf${gid})`}
      />
      <path
        d="M5.8 13.1c0-1.35 1.09-2.45 2.44-2.45h4.03l1.96 1.96h7.33c1.35 0 2.44 1.1 2.44 2.45v1.02H5.8V13.1Z"
        fill="#FFFFFF"
        fillOpacity="0.55"
      />
      <path
        d="M9.2 18.1h13.6"
        stroke="#CBE2FF"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeOpacity="0.9"
      />
      <path
        d="M9.2 20.6h9.4"
        stroke="#CBE2FF"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
    </svg>
  );
}
