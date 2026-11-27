type FilesLogoProps = {
  size?: number;
  className?: string;
};

/** 文件管理品牌标记：文件柜 */
export function FilesLogo({ size = 28, className }: FilesLogoProps) {
  const radius = Math.round(size * 0.25);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden
      className={className}
      style={{ display: "block", borderRadius: radius }}
    >
      <rect width="32" height="32" rx="8" fill="#1677FF" />
      <g transform="translate(6 6) scale(1.25)">
        <path
          d="M4.75 1.75A1.75 1.75 0 0 0 3 3.5v13A1.75 1.75 0 0 0 4.75 18.25h10.5A1.75 1.75 0 0 0 17 16.5v-13a1.75 1.75 0 0 0-1.75-1.75h-10.5Zm0 1.5h10.5c.14 0 .25.11.25.25v13c0 .14-.11.25-.25.25H4.75a.25.25 0 0 1-.25-.25v-13c0-.14.11-.25.25-.25Zm.75 2.5v1.5h9v-1.5h-9Zm0 3v1.5h9v-1.5h-9Z"
          fill="#fff"
        />
      </g>
    </svg>
  );
}
