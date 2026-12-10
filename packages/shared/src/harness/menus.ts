import type { HarnessMenuItem } from "../types.js";

/**
 * 宿主拉取的公开菜单。path 相对本组件域名，必须以 / 开头。
 * 前后端共用这一份定义，服务端通过 modules/harness/menus.ts 转发。
 */
export const HARNESS_MENUS: HarnessMenuItem[] = [
  { key: "files", label: "文件列表", path: "/files" },
  { key: "trash", label: "回收站", path: "/trash" },
  { key: "docs", label: "接口文档", path: "/docs" },
];
