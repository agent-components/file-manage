"use client";

import { FileOutlined, FolderOutlined } from "@ant-design/icons";

/** 侧栏图标：文件夹 */
export function FileMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path
        d="M15 15c.83 0 1.5-.67 1.5-1.5V6c0-.83-.67-1.5-1.5-1.5H9.07c-.5 0-.98-.25-1.26-.68L7.2 2.92c-.28-.42-.75-.67-1.25-.67H3c-.83 0-1.5.67-1.5 1.5v9.75c0 .83.67 1.5 1.5 1.5H15Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 文件类型图标 */
export function FileTypeIcon({ kind }: { kind: "folder" | "file" }) {
  return kind === "folder" ? <FolderOutlined /> : <FileOutlined />;
}
