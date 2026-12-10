import type { AppMenuItem } from "./types.js";

/** 应用侧栏菜单。path 必须以 / 开头。 */
export const APP_MENUS: AppMenuItem[] = [
  { key: "files", label: "文件列表", path: "/files" },
  { key: "trash", label: "回收站", path: "/trash" },
  { key: "docs", label: "接口文档", path: "/docs" },
];
