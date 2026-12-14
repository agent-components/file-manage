/** 登录用户 */
export type AuthUser = {
  id: string;
  account: string;
  displayName: string;
  role: "ADMIN" | "USER";
  email: string | null;
};

/** 分页请求 */
export type PageInput = {
  current?: number;
  pageSize?: number;
};

/** 分页响应 */
export type PageOutput<T> = {
  list: T[];
  total: number;
};

/** 文件类型 */
export type FileKind = "folder" | "file";

/** 文件列表项 */
export type FileListItem = {
  id: string;
  name: string;
  kind: FileKind;
  path: string;
  parentId: string | null;
  size: number;
  contentType: string | null;
  storageKey: string | null;
  createdAt: string;
  updatedAt: string;
  /** 文件夹的直接子项数量，仅文件夹返回 */
  itemCount?: number;
};

/** 文件详情 */
export type FileDetail = FileListItem & {
  ownerId: string;
  sha256: string | null;
  downloadUrl: string | null;
};

/** 文件上传结果 */
export type FileUploadResult = {
  id: string;
  name: string;
  path: string;
  size: number;
  contentType: string | null;
  action: "create" | "overwrite";
};

/** 应用侧栏菜单项 */
export type AppMenuItem = {
  key: string;
  label: string;
  path?: string;
  children?: AppMenuItem[];
};
