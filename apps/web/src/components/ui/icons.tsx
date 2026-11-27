"use client";

import { FileOutlined, FolderOutlined, DeleteOutlined } from "@ant-design/icons";

/** 菜单图标：文件 */
export function FileMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path
        d="M2.25 2.25h4.7v4.7h-4.7v-4.7Zm6.8 0h4.7v4.7h-4.7v-4.7Zm-6.8 6.8h4.7v4.7h-4.7v-4.7Zm6.8 0h4.7v4.7h-4.7v-4.7Z"
        fill="currentColor"
        fillOpacity="0.9"
      />
    </svg>
  );
}

/** 菜单图标：回收站 */
export function TrashMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path
        d="M6.25 1.75h3.5a.75.75 0 0 1 .75.75v.75h3a.75.75 0 0 1 0 1.5H2.5a.75.75 0 0 1 0-1.5h3v-.75a.75.75 0 0 1 .75-.75Zm-.75 2.25v8.5c0 .41.34.75.75.75h3.5c.41 0 .75-.34.75-.75V4H5.5Zm2 2a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 7.5 6Z"
        fill="currentColor"
        fillOpacity="0.9"
      />
    </svg>
  );
}

/** 文件类型图标 */
export function FileTypeIcon({ kind }: { kind: "folder" | "file" }) {
  return kind === "folder" ? <FolderOutlined /> : <FileOutlined />;
}

/** 回收站图标 */
export function TrashIcon() {
  return <DeleteOutlined />;
}
