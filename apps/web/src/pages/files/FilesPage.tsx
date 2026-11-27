import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Breadcrumb,
  Button,
  Dropdown,
  Input,
  Modal,
  Segmented,
  Space,
  Spin,
  message,
} from "antd";
import {
  AppstoreOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  FolderAddOutlined,
  MoreOutlined,
  UnorderedListOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { formatFileSize, type FileListItem } from "@file-manage/shared";
import { useTRPC } from "@/services/trpc";
import { errorMessage, fileToBase64 } from "@/utils";
import { FileTypeGlyph } from "@/components/ui";
import "@/styles/file-ui.css";

type ViewMode = "grid" | "list";

/** 根目录展示名 */
const ROOT_LABEL = "我的文件";

type PendingUpload = { file: File; relativePath: string };

/** 递归展开拖入的文件/目录，保留相对路径。readEntries 单次最多 100 条，需循环读完。 */
async function readEntry(entry: FileSystemEntry, prefix: string, out: PendingUpload[]) {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    out.push({ file, relativePath: prefix ? `${prefix}/${file.name}` : file.name });
    return;
  }
  if (!entry.isDirectory) return;
  const dirPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    for (const child of batch) await readEntry(child, dirPrefix, out);
  }
}

export function FilesPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [messageApi, contextHolder] = message.useMessage();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>("grid");

  const path = searchParams.get("path") ?? "";
  const setPath = (next: string) => {
    setSelectedId(null);
    if (next) setSearchParams({ path: next });
    else setSearchParams({});
  };

  const { data, isFetching } = useQuery(trpc.file.list.queryOptions({ path }));
  const list = data ?? [];

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: trpc.file.pathKey() });
  };

  const uploadMutation = useMutation(trpc.file.uploadBase64.mutationOptions());

  const createFolderMutation = useMutation(
    trpc.file.createFolder.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("目录已创建");
      },
      onError: (error) => messageApi.error(errorMessage(error, "创建失败")),
    })
  );

  const renameMutation = useMutation(
    trpc.file.rename.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("已重命名");
      },
      onError: (error) => messageApi.error(errorMessage(error, "重命名失败")),
    })
  );

  const trashMutation = useMutation(
    trpc.file.trashOne.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("已移入回收站");
      },
      onError: (error) => messageApi.error(errorMessage(error, "操作失败")),
    })
  );

  // 统一上传队列：文件 / 多选文件 / 目录 / 拖拽混合，都走同一条串行流程
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const uploadQueueRef = useRef<Promise<void>>(Promise.resolve());
  const uploadStatsRef = useRef({ pending: 0, done: 0, failed: 0 });

  useEffect(() => {
    // 目录选择依赖 input 上的非标准属性，React 不直接支持
    folderInputRef.current?.setAttribute("webkitdirectory", "");
    folderInputRef.current?.setAttribute("directory", "");
  }, []);

  const enqueueUploads = (items: PendingUpload[]) => {
    if (items.length === 0) return;
    const stats = uploadStatsRef.current;
    stats.pending += items.length;
    setUploading(true);

    for (const item of items) {
      uploadQueueRef.current = uploadQueueRef.current.then(async () => {
        try {
          const base64 = await fileToBase64(item.file);
          await uploadMutation.mutateAsync({
            path,
            filename: item.relativePath,
            contentType: item.file.type,
            base64,
          });
          stats.done += 1;
        } catch (error) {
          stats.failed += 1;
          messageApi.error(errorMessage(error, `${item.file.name} 上传失败`));
        } finally {
          stats.pending -= 1;
          if (stats.pending === 0) {
            setUploading(false);
            invalidate();
            if (stats.done > 0) {
              messageApi.success(
                `已上传 ${stats.done} 个文件${stats.failed > 0 ? `，${stats.failed} 个失败` : ""}`
              );
            }
            uploadStatsRef.current = { pending: 0, done: 0, failed: 0 };
          }
        }
      });
    }
  };

  const onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // 清空 value，允许下次重复选择同一批文件
    event.target.value = "";
    enqueueUploads(
      files.map((file) => ({
        file,
        relativePath:
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      }))
    );
  };

  // 拖拽：浏览器里唯一能同时混入文件和目录的方式
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);

  const onDragAreaEnter = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragging(true);
  };

  const onDragAreaOver = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
  };

  const onDragAreaLeave = () => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  };

  const onDragAreaDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);

    const entries = Array.from(event.dataTransfer.items)
      .map((item) => item.webkitGetAsEntry?.() ?? null)
      .filter((entry): entry is FileSystemEntry => Boolean(entry));

    if (entries.length > 0) {
      const pending: PendingUpload[] = [];
      for (const entry of entries) await readEntry(entry, "", pending);
      enqueueUploads(pending);
      return;
    }

    enqueueUploads(
      Array.from(event.dataTransfer.files).map((file) => ({ file, relativePath: file.name }))
    );
  };

  const onCreateFolder = () => {
    let name = "";
    Modal.confirm({
      title: "新建目录",
      content: (
        <Input
          placeholder="目录名"
          onChange={(event) => {
            name = event.target.value;
          }}
        />
      ),
      onOk: () => {
        if (!name.trim()) {
          messageApi.warning("请输入目录名");
          return Promise.reject(new Error("目录名不能为空"));
        }
        createFolderMutation.mutate({ path, name: name.trim() });
      },
    });
  };

  const onRename = (id: string, currentName: string) => {
    let name = currentName;
    Modal.confirm({
      title: "重命名",
      content: (
        <Input
          defaultValue={currentName}
          onChange={(event) => {
            name = event.target.value;
          }}
        />
      ),
      onOk: () => renameMutation.mutate({ id, name: name.trim() }),
    });
  };

  const crumbs = useMemo(() => {
    const segments = path ? path.split("/") : [];
    const items = [{ title: ROOT_LABEL, path: "" }];
    let acc = "";
    for (const segment of segments) {
      acc = acc ? `${acc}/${segment}` : segment;
      items.push({ title: segment, path: acc });
    }
    return items;
  }, [path]);

  // 目录优先，同类型按名称自然排序
  const sortedList = useMemo(
    () =>
      [...list].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
        return a.name.localeCompare(b.name, "zh-CN", { numeric: true, sensitivity: "base" });
      }),
    [list]
  );

  const totalSize = useMemo(
    () => list.reduce((sum, item) => sum + (item.kind === "file" ? item.size : 0), 0),
    [list]
  );

  const itemMenuItems = [
    { key: "rename", label: "重命名", icon: <EditOutlined /> },
    { key: "trash", label: "移入回收站", icon: <DeleteOutlined />, danger: true },
  ];

  const onItemMenuClick = (item: FileListItem, key: string, domEvent: React.SyntheticEvent) => {
    domEvent.stopPropagation();
    if (key === "rename") onRename(item.id, item.name);
    else trashMutation.mutate({ id: item.id });
  };

  return (
    <div
      className="file-page"
      onDragEnter={onDragAreaEnter}
      onDragOver={onDragAreaOver}
      onDragLeave={onDragAreaLeave}
      onDrop={(event) => {
        void onDragAreaDrop(event);
      }}
    >
      {contextHolder}
      {dragging ? <div className="file-dropzone">松开鼠标，上传到当前目录</div> : null}
      <div className="file-head">
        <div>
          <h1>{path ? path.split("/").pop() : ROOT_LABEL}</h1>
          <p>
            {list.length} 项
            {totalSize > 0 ? ` · ${formatFileSize(totalSize)}` : ""}
          </p>
        </div>
      </div>

      <div className="file-toolbar">
        <Breadcrumb
          items={crumbs.map((item) => ({
            title: <a onClick={() => setPath(item.path)}>{item.title}</a>,
          }))}
        />
        <div className="file-toolbar-actions">
          <Segmented
            value={view}
            onChange={(value) => setView(value as ViewMode)}
            options={[
              { value: "grid", icon: <AppstoreOutlined />, label: "图标" },
              { value: "list", icon: <UnorderedListOutlined />, label: "列表" },
            ]}
          />
          <Button icon={<FolderAddOutlined />} onClick={onCreateFolder}>
            新建文件夹
          </Button>
          <Space.Compact>
            <Button
              type="primary"
              icon={<UploadOutlined />}
              loading={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              上传
            </Button>
            <Dropdown
              trigger={["click"]}
              menu={{
                items: [
                  { key: "files", label: "选择文件（可多选）" },
                  { key: "folder", label: "选择文件夹" },
                ],
                onClick: ({ key }) => {
                  if (key === "files") fileInputRef.current?.click();
                  else folderInputRef.current?.click();
                },
              }}
            >
              <Button
                type="primary"
                icon={<DownOutlined />}
                aria-label="更多上传方式"
                loading={uploading}
              />
            </Dropdown>
          </Space.Compact>
          <input ref={fileInputRef} type="file" multiple hidden onChange={onInputChange} />
          <input ref={folderInputRef} type="file" multiple hidden onChange={onInputChange} />
        </div>
      </div>

      <Spin spinning={isFetching}>
        {sortedList.length === 0 ? (
          <div className="file-canvas">
            <div className="file-empty">
              <span className="file-empty-icon">
                <FileTypeGlyph name="" kind="folder" size={64} />
              </span>
              <span>这个文件夹为空</span>
            </div>
          </div>
        ) : view === "grid" ? (
          <div className="file-canvas">
            <div className="file-grid">
              {sortedList.map((item) => (
                <div
                  key={item.id}
                  className={[
                    "file-cell",
                    item.kind === "folder" ? "is-folder" : "",
                    selectedId === item.id ? "is-selected" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => setSelectedId(item.id)}
                  onDoubleClick={() => {
                    if (item.kind === "folder") setPath(item.path);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && item.kind === "folder") setPath(item.path);
                  }}
                  role="button"
                  tabIndex={0}
                  title={item.name}
                >
                  <span className="file-cell-icon">
                    <FileTypeGlyph name={item.name} kind={item.kind} size={52} />
                  </span>
                  <span className="file-cell-name">{item.name}</span>

                  <Dropdown
                    trigger={["click"]}
                    menu={{
                      items: itemMenuItems,
                      onClick: ({ key, domEvent }) => onItemMenuClick(item, key, domEvent),
                    }}
                  >
                    <Button
                      className="file-cell-action"
                      type="text"
                      size="small"
                      icon={<MoreOutlined />}
                      aria-label={`${item.name} 的更多操作`}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </Dropdown>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="file-canvas file-canvas--list">
            <div className="file-list">
              <div className="file-row file-row--head">
                <span className="file-row-icon" />
                <span className="file-name">名称</span>
                <span className="file-size">大小</span>
                <span className="file-time">修改时间</span>
                <span className="file-row-action" />
              </div>
              {sortedList.map((item) => (
                <div
                  key={item.id}
                  className={[
                    "file-row",
                    item.kind === "folder" ? "is-folder" : "",
                    selectedId === item.id ? "is-selected" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => setSelectedId(item.id)}
                  onDoubleClick={() => {
                    if (item.kind === "folder") setPath(item.path);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && item.kind === "folder") setPath(item.path);
                  }}
                  role="button"
                  tabIndex={0}
                  title={item.name}
                >
                  <span className="file-row-icon">
                    <FileTypeGlyph name={item.name} kind={item.kind} size={24} />
                  </span>
                  <span className="file-name">{item.name}</span>
                  <span className="file-size">
                    {item.kind === "folder" ? "—" : formatFileSize(item.size)}
                  </span>
                  <span className="file-time">{dayjs(item.updatedAt).format("YYYY-MM-DD HH:mm")}</span>
                  <Dropdown
                    trigger={["click"]}
                    menu={{
                      items: itemMenuItems,
                      onClick: ({ key, domEvent }) => onItemMenuClick(item, key, domEvent),
                    }}
                  >
                    <Button
                      className="file-row-action"
                      type="text"
                      size="small"
                      icon={<MoreOutlined />}
                      aria-label={`${item.name} 的更多操作`}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </Dropdown>
                </div>
              ))}
            </div>
          </div>
        )}
      </Spin>
    </div>
  );
}
