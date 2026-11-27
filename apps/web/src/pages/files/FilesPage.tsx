import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Breadcrumb,
  Button,
  Checkbox,
  Dropdown,
  Input,
  Modal,
  Segmented,
  Space,
  Spin,
  Tooltip,
  message,
} from "antd";
import {
  AppstoreOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  FolderAddOutlined,
  MoreOutlined,
  UnorderedListOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { formatFileSize, type FileListItem } from "@file-manage/shared";
import { useTRPC } from "@/services/trpc";
import { canPreview, errorMessage, fileToBase64 } from "@/utils";
import { FileTypeGlyph } from "@/components/ui";
import { FilePreviewModal } from "@/components/files/FilePreviewModal";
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>("grid");
  const [previewFile, setPreviewFile] = useState<FileListItem | null>(null);

  const path = searchParams.get("path") ?? "";
  const setPath = (next: string) => {
    setSelectedIds(new Set());
    setAnchorId(null);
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
      onSuccess: (_data, variables) => {
        invalidate();
        setSelectedIds((prev) => {
          if (!prev.has(variables.id)) return prev;
          const next = new Set(prev);
          next.delete(variables.id);
          return next;
        });
        messageApi.success("已移入回收站");
      },
      onError: (error) => messageApi.error(errorMessage(error, "操作失败")),
    })
  );

  const trashManyMutation = useMutation(
    trpc.file.trashMany.mutationOptions({
      onSuccess: (result) => {
        invalidate();
        setSelectedIds(new Set());
        setAnchorId(null);
        messageApi.success(`已移入回收站 ${result.count} 项`);
      },
      onError: (error) => messageApi.error(errorMessage(error, "批量删除失败")),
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

  const enqueueUploadsRef = useRef(enqueueUploads);
  enqueueUploadsRef.current = enqueueUploads;

  /** Ctrl/⌘ + V：剪贴板里的文件/截图直接上传到当前目录 */
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;

      const clipboard = event.clipboardData;
      if (!clipboard) return;

      const files: File[] = [];
      if (clipboard.files?.length) {
        files.push(...Array.from(clipboard.files));
      } else {
        for (const item of Array.from(clipboard.items ?? [])) {
          if (item.kind !== "file") continue;
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (files.length === 0) return;

      event.preventDefault();
      const stamp = dayjs().format("YYYYMMDD-HHmmss");
      enqueueUploadsRef.current(
        files.map((file, index) => {
          const generic =
            !file.name ||
            file.name === "image.png" ||
            file.name === "blob" ||
            file.name === "null";
          const ext =
            (file.type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg") ||
            "png";
          const relativePath = generic
            ? files.length > 1
              ? `paste-${stamp}-${index + 1}.${ext}`
              : `paste-${stamp}.${ext}`
            : file.name;
          return { file, relativePath };
        })
      );
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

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

  const selectedCount = selectedIds.size;
  const allSelected = sortedList.length > 0 && selectedCount === sortedList.length;

  const selectRange = (fromId: string, toId: string) => {
    const fromIndex = sortedList.findIndex((item) => item.id === fromId);
    const toIndex = sortedList.findIndex((item) => item.id === toId);
    if (fromIndex < 0 || toIndex < 0) return new Set([toId]);
    const [start, end] = fromIndex < toIndex ? [fromIndex, toIndex] : [toIndex, fromIndex];
    return new Set(sortedList.slice(start, end + 1).map((item) => item.id));
  };

  const onItemSelect = (item: FileListItem, event: React.MouseEvent | React.KeyboardEvent) => {
    const multi = "metaKey" in event && (event.metaKey || event.ctrlKey);
    const range = "shiftKey" in event && event.shiftKey;

    if (range && anchorId) {
      setSelectedIds(selectRange(anchorId, item.id));
      return;
    }

    if (multi) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(item.id)) next.delete(item.id);
        else next.add(item.id);
        return next;
      });
      setAnchorId(item.id);
      return;
    }

    setSelectedIds(new Set([item.id]));
    setAnchorId(item.id);
  };

  const toggleChecked = (item: FileListItem, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(item.id);
      else next.delete(item.id);
      return next;
    });
    setAnchorId(item.id);
  };

  const onOpenItem = (item: FileListItem) => {
    if (item.kind === "folder") {
      setPath(item.path);
      return;
    }
    if (canPreview(item.name, item.contentType)) {
      setPreviewFile(item);
    }
  };

  const onTrashSelected = () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    Modal.confirm({
      title: `移入回收站（${ids.length} 项）`,
      content: "选中的文件将移入回收站，可稍后恢复。",
      okText: "移入回收站",
      okButtonProps: { danger: true },
      onOk: () => trashManyMutation.mutateAsync({ ids }),
    });
  };

  const itemMenuItems = (item: FileListItem) => {
    const items: { key: string; label: string; icon: React.ReactNode; danger?: boolean }[] = [];
    if (item.kind === "file" && canPreview(item.name, item.contentType)) {
      items.push({ key: "preview", label: "预览", icon: <EyeOutlined /> });
    }
    items.push(
      { key: "rename", label: "重命名", icon: <EditOutlined /> },
      { key: "trash", label: "移入回收站", icon: <DeleteOutlined />, danger: true }
    );
    return items;
  };

  const onItemMenuClick = (item: FileListItem, key: string, domEvent: React.SyntheticEvent) => {
    domEvent.stopPropagation();
    if (key === "preview") setPreviewFile(item);
    else if (key === "rename") onRename(item.id, item.name);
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

      <div className="file-topbar">
        <div className="file-topbar-left">
          <Breadcrumb
            className="file-path"
            items={crumbs.map((item, index) => ({
              title:
                index === crumbs.length - 1 ? (
                  <span className="file-path-current">{item.title}</span>
                ) : (
                  <a onClick={() => setPath(item.path)}>{item.title}</a>
                ),
            }))}
          />
          <span className="file-topbar-meta">
            {list.length} 项
            {totalSize > 0 ? ` · ${formatFileSize(totalSize)}` : ""}
          </span>
        </div>
        <div className="file-topbar-actions">
          <Segmented
            size="small"
            value={view}
            onChange={(value) => setView(value as ViewMode)}
            options={[
              { value: "grid", icon: <AppstoreOutlined />, className: "file-view-opt" },
              { value: "list", icon: <UnorderedListOutlined />, className: "file-view-opt" },
            ]}
          />
          <Button size="small" icon={<FolderAddOutlined />} onClick={onCreateFolder}>
            新建文件夹
          </Button>
          <Space.Compact>
            <Button
              type="primary"
              size="small"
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
                size="small"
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

      <div className={["file-canvas", view === "list" ? "file-canvas--list" : ""].filter(Boolean).join(" ")}>
        <Spin spinning={isFetching}>
          {sortedList.length === 0 ? (
            <div className="file-empty">
              <span className="file-empty-icon">
                <FileTypeGlyph name="" kind="folder" size={64} />
              </span>
              <span>这个文件夹为空</span>
            </div>
          ) : view === "grid" ? (
            <div className="file-grid">
              {sortedList.map((item) => {
                const selected = selectedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={[
                      "file-cell",
                      item.kind === "folder" ? "is-folder" : "",
                      selected ? "is-selected" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={(event) => onItemSelect(item, event)}
                    onDoubleClick={() => onOpenItem(item)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") onOpenItem(item);
                      if (event.key === " " || event.key === "Spacebar") {
                        event.preventDefault();
                        onItemSelect(item, event);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    title={item.name}
                    aria-selected={selected}
                  >
                    <span
                      className="file-cell-check"
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <Checkbox
                        checked={selected}
                        onChange={(event) => toggleChecked(item, event.target.checked)}
                        aria-label={`选择 ${item.name}`}
                      />
                    </span>
                    <span className="file-cell-icon">
                      <FileTypeGlyph name={item.name} kind={item.kind} size={item.kind === "folder" ? 52 : 48} />
                    </span>
                    <Tooltip title={item.name} mouseEnterDelay={0.35}>
                      <span className="file-cell-name">{item.name}</span>
                    </Tooltip>

                    <Dropdown
                      trigger={["click"]}
                      menu={{
                        items: itemMenuItems(item),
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
                );
              })}
            </div>
          ) : (
            <div className="file-list">
              <div className="file-row file-row--head">
                <span className="file-row-check">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={selectedCount > 0 && !allSelected}
                    onChange={(event) => {
                      if (event.target.checked) {
                        setSelectedIds(new Set(sortedList.map((item) => item.id)));
                        setAnchorId(sortedList[0]?.id ?? null);
                      } else {
                        setSelectedIds(new Set());
                        setAnchorId(null);
                      }
                    }}
                    aria-label="全选"
                  />
                </span>
                <span className="file-row-icon" />
                <span className="file-name">名称</span>
                <span className="file-size">大小</span>
                <span className="file-time">修改时间</span>
                <span className="file-row-action" />
              </div>
              {sortedList.map((item) => {
                const selected = selectedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={[
                      "file-row",
                      item.kind === "folder" ? "is-folder" : "",
                      selected ? "is-selected" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    onClick={(event) => onItemSelect(item, event)}
                    onDoubleClick={() => onOpenItem(item)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") onOpenItem(item);
                    }}
                    role="button"
                    tabIndex={0}
                    title={item.name}
                    aria-selected={selected}
                  >
                    <span
                      className="file-row-check"
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <Checkbox
                        checked={selected}
                        onChange={(event) => toggleChecked(item, event.target.checked)}
                        aria-label={`选择 ${item.name}`}
                      />
                    </span>
                    <span className="file-row-icon">
                      <FileTypeGlyph name={item.name} kind={item.kind} size={24} />
                    </span>
                    <Tooltip title={item.name} mouseEnterDelay={0.35}>
                      <span className="file-name">{item.name}</span>
                    </Tooltip>
                    <span className="file-size">
                      {item.kind === "folder" ? "—" : formatFileSize(item.size)}
                    </span>
                    <span className="file-time">
                      {dayjs(item.updatedAt).format("YYYY-MM-DD HH:mm")}
                    </span>
                    <Dropdown
                      trigger={["click"]}
                      menu={{
                        items: itemMenuItems(item),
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
                );
              })}
            </div>
          )}
        </Spin>
      </div>

      {selectedCount > 0 ? (
        <div className="file-selection-dock">
          <span className="file-selection-dock-count">已选 {selectedCount} 项</span>
          <span className="file-selection-dock-sep" />
          <button
            type="button"
            className="file-selection-dock-btn"
            onClick={() => {
              if (allSelected) {
                setSelectedIds(new Set());
                setAnchorId(null);
              } else {
                setSelectedIds(new Set(sortedList.map((item) => item.id)));
                setAnchorId(sortedList[0]?.id ?? null);
              }
            }}
          >
            {allSelected ? "取消全选" : "全选"}
          </button>
          <button
            type="button"
            className="file-selection-dock-btn"
            onClick={() => setSelectedIds(new Set())}
          >
            取消
          </button>
          <button
            type="button"
            className="file-selection-dock-btn is-danger"
            disabled={trashManyMutation.isPending}
            onClick={onTrashSelected}
          >
            <DeleteOutlined />
            移入回收站
          </button>
        </div>
      ) : null}

      <FilePreviewModal
        file={previewFile}
        open={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
      />
    </div>
  );
}
