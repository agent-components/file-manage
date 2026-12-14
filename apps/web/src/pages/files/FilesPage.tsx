import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { message } from "antd";
import dayjs from "dayjs";
import { formatFileSize, type FileListItem } from "@file-manage/shared";
import { useTRPC } from "@/services/trpc";
import { createPreviewLink, previewEmbedUrl, uploadFileContent } from "@/services";
import { canPreview, downloadFile, errorMessage } from "@/utils";
import { extensionOf, FileTypeGlyph, FolderIcon } from "@/components/ui";
import { FilePreviewModal } from "@/components/files/FilePreviewModal";
import "@/styles/file-ui.css";

type ViewMode = "grid" | "list";

const ROOT_LABEL = "文件列表";
const VIEW_KEY = "file-manage:view";
const RECENT_KEY = "file-manage:recent-searches";

type PendingUpload = { file: File; relativePath: string };

type UploadStatus = "queued" | "uploading" | "done" | "error" | "canceled";

type UploadJob = {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  loaded: number;
  status: UploadStatus;
  file: File;
};

type NameDialog =
  | { kind: "create"; name: string; error: boolean }
  | { kind: "rename"; id: string; name: string; error: boolean };

type RowMenu = { item: FileListItem; x: number; y: number };

function readView(): ViewMode {
  const saved = localStorage.getItem(VIEW_KEY);
  return saved === "grid" ? "grid" : "list";
}

function readRecents(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string").slice(0, 8);
  } catch {
    return [];
  }
}

function formatDriveTime(value: string) {
  const time = dayjs(value);
  const now = dayjs();
  if (time.isSame(now, "day")) return `今天 ${time.format("HH:mm")}`;
  if (time.isSame(now.subtract(1, "day"), "day")) return `昨天 ${time.format("HH:mm")}`;
  if (time.isSame(now, "year")) return time.format("MM-DD HH:mm");
  return time.format("YYYY-MM-DD");
}

function typeLabel(name: string) {
  const ext = extensionOf(name);
  if (!ext) return "文件";
  return ext.slice(0, 5).toUpperCase();
}

function sizeLabel(item: FileListItem) {
  if (item.kind === "folder") {
    return typeof item.itemCount === "number" ? `${item.itemCount} 项` : "—";
  }
  return formatFileSize(item.size);
}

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
  for (; ;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    for (const child of batch) await readEntry(child, dirPrefix, out);
  }
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // 剪贴板 API 不可用时退回 textarea
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  document.execCommand("copy");
  document.body.removeChild(area);
}

function DriveCheck({
  checked,
  mixed,
  label,
  onChange,
}: {
  checked: boolean;
  mixed?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      className={["drive-check", checked || mixed ? "is-on" : ""].filter(Boolean).join(" ")}
      role="checkbox"
      aria-checked={mixed ? "mixed" : checked}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onChange(mixed ? true : !checked);
      }}
    >
      {mixed ? (
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M2 5h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      ) : checked ? (
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path
            d="M2 5.2 4.1 7.3 8 3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
    </button>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <circle cx="7.33" cy="7.33" r="5.33" stroke="currentColor" strokeWidth="1.33" />
      <path d="M11.11 11.11 14 14" stroke="currentColor" strokeWidth="1.33" strokeLinecap="round" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M8 10V2l3.33 3.33M8 2 4.67 5.33M14 10v2.67c0 .35-.14.69-.39.94-.25.25-.59.39-.94.39H3.33c-.36 0-.7-.14-.95-.39A1.33 1.33 0 0 1 2 12.67V10"
        stroke="currentColor"
        strokeWidth="1.33"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FolderPlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M13.33 13.33c.74 0 1.34-.6 1.34-1.33V5.33c0-.35-.14-.69-.39-.94-.25-.25-.59-.39-.95-.39H8.07c-.46 0-.88-.22-1.13-.6L6.4 2.6c-.25-.37-.66-.6-1.11-.6H2.67c-.74 0-1.34.6-1.34 1.33V12c0 .74.6 1.33 1.34 1.33h10.66Z"
        stroke="currentColor"
        strokeWidth="1.33"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M8 6.67v4M6 8.67h4" stroke="currentColor" strokeWidth="1.33" strokeLinecap="round" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M5 3.13h8.13M5 7.5h8.13M5 11.88h8.13M1.88 3.13h.01M1.88 7.5h.01M1.88 11.88h.01"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.25" />
      <rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.25" />
      <rect x="2" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.25" />
      <rect x="9" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.25" />
    </svg>
  );
}

export function FilesPage() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [messageApi, contextHolder] = message.useMessage();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>(readView);
  const [previewFile, setPreviewFile] = useState<FileListItem | null>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [recents, setRecents] = useState<string[]>(readRecents);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dialog, setDialog] = useState<NameDialog | null>(null);
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const [toast, setToast] = useState<{ id: number; count: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const path = searchParams.get("path") ?? "";
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLLabelElement>(null);
  const uploadRef = useRef<HTMLDivElement>(null);
  const uploadQueueRef = useRef<Promise<void>>(Promise.resolve());
  const jobStateRef = useRef<Map<string, UploadJob>>(new Map());
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const messageRef = useRef(messageApi);
  messageRef.current = messageApi;
  const dragDepthRef = useRef(0);

  const setPath = (next: string) => {
    setSelectedIds(new Set());
    setAnchorId(null);
    setQuery("");
    setMenu(null);
    if (next) setSearchParams({ path: next });
    else setSearchParams({});
  };

  const { data, isPending, isError, refetch } = useQuery(trpc.file.list.queryOptions({ path }));
  const list = data ?? [];

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: trpc.file.pathKey() });
  };

  const createFolderMutation = useMutation(
    trpc.file.createFolder.mutationOptions({
      onSuccess: () => {
        invalidate();
        messageApi.success("文件夹已创建");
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

  const deleteMutation = useMutation(
    trpc.file.deleteOne.mutationOptions({
      onSuccess: (_data, variables) => {
        invalidate();
        setSelectedIds((prev) => {
          if (!prev.has(variables.id)) return prev;
          const next = new Set(prev);
          next.delete(variables.id);
          return next;
        });
        messageApi.success("已删除");
      },
      onError: (error) => messageApi.error(errorMessage(error, "删除失败")),
    })
  );

  const deleteManyMutation = useMutation(
    trpc.file.deleteMany.mutationOptions({
      onSuccess: (result) => {
        invalidate();
        setSelectedIds(new Set());
        setAnchorId(null);
        messageApi.success(`已删除 ${result.count} 项`);
      },
      onError: (error) => messageApi.error(errorMessage(error, "删除失败")),
    })
  );

  useEffect(() => {
    folderInputRef.current?.setAttribute("webkitdirectory", "");
    folderInputRef.current?.setAttribute("directory", "");
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (uploadOpen && uploadRef.current && !uploadRef.current.contains(target)) setUploadOpen(false);
      if (searchOpen && searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
      if (menu && !(target instanceof Element && target.closest(".drive-menu"))) setMenu(null);
    };
    window.addEventListener("mousedown", onPointer);
    return () => window.removeEventListener("mousedown", onPointer);
  }, [uploadOpen, searchOpen, menu]);

  const updateJob = (id: string, patch: Partial<UploadJob>) => {
    const current = jobStateRef.current.get(id);
    if (!current) return;
    const next = { ...current, ...patch };
    jobStateRef.current.set(id, next);
    setJobs([...jobStateRef.current.values()]);
  };

  const settleUploads = () => {
    const current = [...jobStateRef.current.values()];
    if (current.some((job) => job.status === "queued" || job.status === "uploading")) return;
    const done = current.filter((job) => job.status === "done").length;
    jobStateRef.current.clear();
    controllersRef.current.clear();
    setJobs([]);
    if (done > 0) {
      invalidate();
      setToast({ id: Date.now(), count: done });
    }
  };

  const enqueueUploads = (items: PendingUpload[]) => {
    if (items.length === 0) return;
    const targetPath = path;
    const created: UploadJob[] = items.map((item) => ({
      id: crypto.randomUUID(),
      name: item.relativePath.split("/").pop() || item.file.name,
      relativePath: item.relativePath,
      size: item.file.size,
      loaded: 0,
      status: "queued",
      file: item.file,
    }));
    for (const job of created) jobStateRef.current.set(job.id, job);
    setJobs([...jobStateRef.current.values()]);

    for (const job of created) {
      const controller = new AbortController();
      controllersRef.current.set(job.id, controller);
      uploadQueueRef.current = uploadQueueRef.current.then(async () => {
        const current = jobStateRef.current.get(job.id);
        if (!current || current.status === "canceled") return;
        updateJob(job.id, { status: "uploading" });
        try {
          await uploadFileContent({
            path: targetPath,
            filename: job.relativePath,
            file: job.file,
            signal: controller.signal,
            onProgress: (loaded, total) => {
              const latest = jobStateRef.current.get(job.id);
              if (!latest || latest.status !== "uploading") return;
              const previous = latest.size ? latest.loaded / latest.size : 0;
              const next = total ? loaded / total : 0;
              if (loaded !== total && next - previous < 0.01) return;
              updateJob(job.id, { loaded, size: total || latest.size });
            },
          });
          updateJob(job.id, { status: "done", loaded: job.file.size });
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            updateJob(job.id, { status: "canceled" });
            return;
          }
          updateJob(job.id, { status: "error" });
          messageRef.current.error(errorMessage(error, `${job.name} 上传失败`));
        }
      });
    }

    uploadQueueRef.current = uploadQueueRef.current.then(() => {
      settleUploads();
    });
  };

  const enqueueUploadsRef = useRef(enqueueUploads);
  enqueueUploadsRef.current = enqueueUploads;

  const cancelJob = (id: string) => {
    const current = jobStateRef.current.get(id);
    if (!current || (current.status !== "queued" && current.status !== "uploading")) return;
    controllersRef.current.get(id)?.abort();
    updateJob(id, { status: "canceled" });
  };

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      const clipboard = event.clipboardData;
      if (!clipboard) return;
      const files: File[] = [];
      if (clipboard.files?.length) files.push(...Array.from(clipboard.files));
      else {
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
            !file.name || file.name === "image.png" || file.name === "blob" || file.name === "null";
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
    event.target.value = "";
    enqueueUploads(
      files.map((file) => ({
        file,
        relativePath:
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      }))
    );
  };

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

  const sortedList = useMemo(
    () =>
      [...list].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
        return a.name.localeCompare(b.name, "zh-CN", { numeric: true, sensitivity: "base" });
      }),
    [list]
  );

  const visibleList = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return sortedList;
    return sortedList.filter((item) => item.name.toLowerCase().includes(keyword));
  }, [sortedList, query]);

  const searching = query.trim().length > 0;
  const folderCount = list.filter((item) => item.kind === "folder").length;
  const fileCount = list.length - folderCount;
  const selectedCount = selectedIds.size;
  const allSelected = visibleList.length > 0 && visibleList.every((item) => selectedIds.has(item.id));
  const someSelected = visibleList.some((item) => selectedIds.has(item.id));
  const selectedItems = visibleList.filter((item) => selectedIds.has(item.id));
  const visibleJobs = jobs.filter((job) => job.status !== "canceled");
  const activeJobs = jobs.filter((job) => job.status === "queued" || job.status === "uploading").length;

  const selectRange = (fromId: string, toId: string) => {
    const fromIndex = visibleList.findIndex((item) => item.id === fromId);
    const toIndex = visibleList.findIndex((item) => item.id === toId);
    if (fromIndex < 0 || toIndex < 0) return new Set([toId]);
    const [start, end] = fromIndex < toIndex ? [fromIndex, toIndex] : [toIndex, fromIndex];
    return new Set(visibleList.slice(start, end + 1).map((item) => item.id));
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

  const setAllVisible = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(visibleList.map((item) => item.id)));
      setAnchorId(visibleList[0]?.id ?? null);
      return;
    }
    setSelectedIds(new Set());
    setAnchorId(null);
  };

  const onOpenItem = (item: FileListItem) => {
    if (item.kind === "folder") {
      setPath(item.path);
      return;
    }
    if (canPreview(item.name, item.contentType)) {
      setPreviewFile(item);
      return;
    }
    void downloadFile(item.id, item.name).catch((error) => {
      messageApi.error(errorMessage(error, "下载失败"));
    });
  };

  const onDownload = async (items: FileListItem[]) => {
    const files = items.filter((item) => item.kind === "file");
    if (files.length === 0) {
      messageApi.info("文件夹暂不支持下载");
      return;
    }
    try {
      for (const file of files) await downloadFile(file.id, file.name);
    } catch (error) {
      messageApi.error(errorMessage(error, "下载失败"));
    }
  };

  const onShare = async (items: FileListItem[]) => {
    const files = items.filter((item) => item.kind === "file");
    if (files.length === 0) {
      messageApi.info("文件夹暂不支持分享");
      return;
    }
    try {
      const links: string[] = [];
      for (const file of files) {
        const { token } = await createPreviewLink(file.id);
        links.push(previewEmbedUrl(token));
      }
      await copyText(links.join("\n"));
      messageApi.success(
        files.length === 1 ? "分享链接已复制，可直接用于 iframe" : `已复制 ${files.length} 个分享链接`
      );
    } catch (error) {
      messageApi.error(errorMessage(error, "生成分享链接失败"));
    }
  };

  const rememberQuery = (value: string) => {
    const text = value.trim();
    if (!text) return;
    setRecents((prev) => {
      const next = [text, ...prev.filter((item) => item !== text)].slice(0, 8);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    });
  };

  const changeView = (next: ViewMode) => {
    setView(next);
    localStorage.setItem(VIEW_KEY, next);
  };

  const openMenu = (item: FileListItem, x: number, y: number) => {
    const width = 180;
    const height = 240;
    setMenu({
      item,
      x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
  };

  const submitDialog = () => {
    if (!dialog) return;
    const name = dialog.name.trim();
    if (!name) {
      setDialog({ ...dialog, error: true });
      return;
    }
    if (dialog.kind === "create") {
      createFolderMutation.mutate(
        { path, name },
        { onSuccess: () => setDialog(null) }
      );
      return;
    }
    renameMutation.mutate(
      { id: dialog.id, name },
      { onSuccess: () => setDialog(null) }
    );
  };

  const summary = searching ? (
    <>
      「{query.trim()}」的搜索结果 · <b>{visibleList.length}</b> 项
    </>
  ) : isPending ? (
    "正在加载…"
  ) : (
    <>
      共 <b>{list.length}</b> 项
      {folderCount > 0 && fileCount > 0
        ? ` · ${folderCount} 个文件夹，${fileCount} 个文件`
        : folderCount > 0
          ? ` · ${folderCount} 个文件夹`
          : fileCount > 0
            ? ` · ${fileCount} 个文件`
            : ""}
    </>
  );

  const renderRow = (item: FileListItem) => {
    const selected = selectedIds.has(item.id);
    return (
      <div
        key={item.id}
        className={["drive-row", item.kind === "folder" ? "is-folder" : "", selected ? "is-selected" : ""]
          .filter(Boolean)
          .join(" ")}
        role="row"
        tabIndex={0}
        aria-selected={selected}
        onClick={(event) => onItemSelect(item, event)}
        onDoubleClick={() => onOpenItem(item)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          openMenu(item, event.clientX, event.clientY);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") onOpenItem(item);
        }}
      >
        <span className="drive-row-check">
          <DriveCheck
            checked={selected}
            label={`选择 ${item.name}`}
            onChange={(next) => toggleChecked(item, next)}
          />
        </span>
        <span className="drive-row-icon">
          <FileTypeGlyph name={item.name} kind={item.kind} size={28} />
        </span>
        <span className="drive-row-name">
          <span className="drive-row-title">{item.name}</span>
          {item.kind === "file" ? <span className="drive-ext">{typeLabel(item.name)}</span> : null}
        </span>
        <span className="drive-row-size">{sizeLabel(item)}</span>
        <span className="drive-row-time">{formatDriveTime(item.updatedAt)}</span>
        <span className="drive-row-hover">
          {item.kind === "file" ? (
            <>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void onDownload([item]);
                }}
              >
                下载
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void onShare([item]);
                }}
              >
                分享
              </button>
            </>
          ) : null}
        </span>
      </div>
    );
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
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest(".drive-row, .file-card, .drive-menu")) return;
        setMenu(null);
      }}
    >
      {contextHolder}
      {dragging ? (
        <div className="file-dropzone">
          <UploadIcon />
          <span>松开鼠标，上传到当前目录</span>
        </div>
      ) : null}

      <header className="drive-toolbar">
        <nav className="drive-crumb" aria-label="当前位置">
          {crumbs.map((item, index) => {
            const last = index === crumbs.length - 1;
            return (
              <span className="drive-crumb-item" key={item.path || "root"}>
                {index > 0 ? <span className="drive-crumb-sep">›</span> : null}
                {last ? (
                  <span className="drive-crumb-current">{item.title}</span>
                ) : (
                  <button type="button" onClick={() => setPath(item.path)}>
                    {item.title}
                  </button>
                )}
              </span>
            );
          })}
        </nav>

        <div className="drive-toolbar-actions">
          <label className={["drive-search", searchOpen ? "is-focus" : ""].filter(Boolean).join(" ")} ref={searchRef}>
            <SearchIcon />
            <input
              value={query}
              placeholder="搜索文件"
              aria-label="搜索文件"
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedIds(new Set());
                setAnchorId(null);
              }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => rememberQuery(query)}
              onKeyDown={(event) => {
                if (event.key === "Enter") rememberQuery(query);
                if (event.key === "Escape") setSearchOpen(false);
              }}
            />
            {query ? (
              <button
                type="button"
                className="drive-search-clear"
                aria-label="清除搜索"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setQuery("")}
              >
                ×
              </button>
            ) : null}
            {searchOpen && !query.trim() && recents.length > 0 ? (
              <div className="drive-recent">
                <div className="drive-recent-head">
                  <span>最近搜索</span>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setRecents([]);
                      localStorage.removeItem(RECENT_KEY);
                    }}
                  >
                    清空
                  </button>
                </div>
                {recents.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="drive-recent-item"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setQuery(item);
                      setSearchOpen(false);
                    }}
                  >
                    {item}
                  </button>
                ))}
              </div>
            ) : null}
          </label>

          <button
            type="button"
            className="drive-ghost"
            onClick={() => setDialog({ kind: "create", name: "", error: false })}
          >
            <FolderPlusIcon />
            新建文件夹
          </button>

          <div className="drive-upload" ref={uploadRef}>
            <button type="button" className="drive-upload-main" onClick={() => fileInputRef.current?.click()}>
              <UploadIcon />
              上传
            </button>
            <button
              type="button"
              className="drive-upload-caret"
              aria-label="更多上传方式"
              aria-expanded={uploadOpen}
              onClick={() => setUploadOpen((open) => !open)}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {uploadOpen ? (
              <div className="drive-upload-menu">
                <button
                  type="button"
                  onClick={() => {
                    setUploadOpen(false);
                    fileInputRef.current?.click();
                  }}
                >
                  上传文件
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUploadOpen(false);
                    folderInputRef.current?.click();
                  }}
                >
                  上传文件夹
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="drive-subbar">
        {selectedCount > 0 ? (
          <div className="drive-selectbar">
            <span className="drive-selectbar-count">已选 {selectedCount} 项</span>
            <span className="drive-selectbar-sep" />
            <button
              type="button"
              disabled={!selectedItems.some((item) => item.kind === "file")}
              onClick={() => void onDownload(selectedItems)}
            >
              下载
            </button>
            <button
              type="button"
              disabled={!selectedItems.some((item) => item.kind === "file")}
              onClick={() => void onShare(selectedItems)}
            >
              分享
            </button>
            <button
              type="button"
              className="is-danger"
              disabled={deleteManyMutation.isPending}
              onClick={() => deleteManyMutation.mutate({ ids: selectedItems.map((item) => item.id) })}
            >
              删除
            </button>
            <span className="drive-selectbar-sep" />
            <button type="button" aria-label="取消选择" onClick={() => setAllVisible(false)}>
              ×
            </button>
          </div>
        ) : (
          <p className="drive-count">{summary}</p>
        )}
        {selectedCount === 0 ? (
          <div className="drive-view" role="group" aria-label="视图">
            <button
              type="button"
              className={view === "list" ? "is-on" : undefined}
              aria-label="列表视图"
              aria-pressed={view === "list"}
              onClick={() => changeView("list")}
            >
              <ListIcon />
            </button>
            <button
              type="button"
              className={view === "grid" ? "is-on" : undefined}
              aria-label="网格视图"
              aria-pressed={view === "grid"}
              onClick={() => changeView("grid")}
            >
              <GridIcon />
            </button>
          </div>
        ) : null}
      </div>

      <input ref={fileInputRef} type="file" multiple hidden onChange={onInputChange} />
      <input ref={folderInputRef} type="file" multiple hidden onChange={onInputChange} />

      <div className="file-canvas">
        {isPending ? (
          <div className="drive-table" aria-busy="true">
            <div className="drive-row drive-row--head">
              <span />
              <span />
              <span>名称</span>
              <span className="drive-row-size">大小</span>
              <span className="drive-row-time">修改时间</span>
              <span />
            </div>
            {Array.from({ length: 6 }, (_, index) => (
              <div className="drive-row" key={index}>
                <span className="drive-skel drive-skel--check" />
                <span className="drive-skel drive-skel--icon" />
                <span className="drive-skel drive-skel--name" />
                <span className="drive-skel drive-skel--meta" />
                <span className="drive-skel drive-skel--meta" />
                <span />
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="file-empty-card">
            <div className="file-empty-title">文件列表加载失败</div>
            <div className="file-empty-desc">请检查网络后重试</div>
            <div className="file-empty-actions">
              <button type="button" className="drive-ghost" onClick={() => void refetch()}>
                重新加载
              </button>
            </div>
          </div>
        ) : visibleList.length === 0 ? (
          searching ? (
            <div className="file-empty-card">
              <div className="file-empty-art">
                <SearchIcon />
              </div>
              <div className="file-empty-title">没有找到与「{query.trim()}」相关的文件</div>
              <div className="file-empty-desc">试试更短的关键词，或检查拼写</div>
            </div>
          ) : (
            <div className="file-empty-card">
              <div className="file-empty-art">
                <FolderIcon size={96} />
              </div>
              <div className="file-empty-title">这个文件夹还是空的</div>
              <div className="file-empty-desc">把文件拖到这里，或选择下面的操作</div>
              <div className="file-empty-actions">
                <button type="button" className="drive-upload" onClick={() => fileInputRef.current?.click()}>
                  <span className="drive-upload-main">
                    <UploadIcon />
                    上传文件
                  </span>
                </button>
                <button
                  type="button"
                  className="drive-ghost"
                  onClick={() => setDialog({ kind: "create", name: "", error: false })}
                >
                  <FolderPlusIcon />
                  新建文件夹
                </button>
              </div>
            </div>
          )
        ) : view === "list" ? (
          <div className="drive-table" role="table">
            <div className="drive-row drive-row--head" role="row">
              <span className="drive-row-check">
                <DriveCheck
                  checked={allSelected}
                  mixed={someSelected && !allSelected}
                  label="全选"
                  onChange={setAllVisible}
                />
              </span>
              <span />
              <span>名称</span>
              <span className="drive-row-size">大小</span>
              <span className="drive-row-time">修改时间</span>
              <span />
            </div>
            {visibleList.map(renderRow)}
          </div>
        ) : (
          <div className="file-grid">
            {visibleList.map((item) => {
              const selected = selectedIds.has(item.id);
              const meta =
                item.kind === "folder"
                  ? `${sizeLabel(item)} · ${formatDriveTime(item.updatedAt)}`
                  : `${typeLabel(item.name)} · ${formatFileSize(item.size)} · ${formatDriveTime(item.updatedAt)}`;
              return (
                <div
                  key={item.id}
                  className={["file-card", selected ? "is-selected" : ""].filter(Boolean).join(" ")}
                  role="row"
                  tabIndex={0}
                  aria-selected={selected}
                  onClick={(event) => onItemSelect(item, event)}
                  onDoubleClick={() => onOpenItem(item)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    openMenu(item, event.clientX, event.clientY);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") onOpenItem(item);
                  }}
                >
                  <span className="file-card-check">
                    <DriveCheck
                      checked={selected}
                      label={`选择 ${item.name}`}
                      onChange={(next) => toggleChecked(item, next)}
                    />
                  </span>
                  <button
                    type="button"
                    className="file-card-more"
                    aria-label={`${item.name} 的更多操作`}
                    onClick={(event) => {
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMenu(item, rect.left, rect.bottom + 4);
                    }}
                  >
                    ···
                  </button>
                  <div className="file-card-icon">
                    <FileTypeGlyph name={item.name} kind={item.kind} size={item.kind === "folder" ? 72 : 64} />
                  </div>
                  <div className="file-card-body">
                    <div className="file-card-name">{item.name}</div>
                    <div className="file-card-meta">{meta}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {visibleJobs.length > 0 ? (
        <aside className="drive-uploads" aria-live="polite">
          <div className="drive-uploads-head">正在上传 · {activeJobs} 项进行中</div>
          {visibleJobs.map((job) => {
            const percent = job.size > 0 ? Math.min(100, Math.round((job.loaded / job.size) * 100)) : 0;
            return (
              <div className="drive-upload-row" key={job.id}>
                <FileTypeGlyph name={job.name} kind="file" size={22} />
                <div className="drive-upload-name">{job.name}</div>
                <div
                  className={[
                    "drive-upload-state",
                    job.status === "done" ? "is-done" : "",
                    job.status === "error" ? "is-error" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {job.status === "done"
                    ? "已完成"
                    : job.status === "error"
                      ? "失败"
                      : job.status === "queued"
                        ? "等待中"
                        : `${percent}%`}
                </div>
                <div className="drive-upload-meta">
                  {job.status === "uploading"
                    ? `${formatFileSize(job.loaded)} / ${formatFileSize(job.size)}`
                    : formatFileSize(job.size)}
                </div>
                {job.status === "uploading" || job.status === "queued" ? (
                  <button type="button" className="drive-upload-cancel" onClick={() => cancelJob(job.id)}>
                    取消
                  </button>
                ) : (
                  <span />
                )}
                {job.status === "uploading" ? (
                  <div className="drive-upload-bar">
                    <span style={{ width: `${percent}%` }} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </aside>
      ) : null}

      {toast ? (
        <div className="drive-toast" role="status">
          <span className="drive-toast-mark">✓</span>
          已上传 {toast.count} 个文件
        </div>
      ) : null}

      {menu
        ? createPortal(
          <div
            className="drive-menu"
            style={{ left: menu.x, top: menu.y }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                onOpenItem(menu.item);
                setMenu(null);
              }}
            >
              打开
            </button>
            {menu.item.kind === "file" ? (
              <button
                type="button"
                onClick={() => {
                  void onDownload([menu.item]);
                  setMenu(null);
                }}
              >
                下载
              </button>
            ) : null}
            {menu.item.kind === "file" ? (
              <button
                type="button"
                onClick={() => {
                  void onShare([menu.item]);
                  setMenu(null);
                }}
              >
                分享
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setDialog({ kind: "rename", id: menu.item.id, name: menu.item.name, error: false });
                setMenu(null);
              }}
            >
              重命名
            </button>
            <div className="drive-menu-sep" />
            <button
              type="button"
              className="is-danger"
              onClick={() => {
                deleteMutation.mutate({ id: menu.item.id });
                setMenu(null);
              }}
            >
              删除
            </button>
          </div>,
          document.body
        )
        : null}

      {dialog
        ? createPortal(
          <div
            className="drive-modal-mask"
            onMouseDown={() => setDialog(null)}
          >
            <div
              className="drive-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="drive-name-title"
              onMouseDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Escape") setDialog(null);
              }}
            >
              <div className="drive-modal-head">
                <FolderIcon size={28} />
                <span id="drive-name-title">{dialog.kind === "create" ? "新建文件夹" : "重命名"}</span>
                <button type="button" aria-label="关闭" onClick={() => setDialog(null)}>
                  ×
                </button>
              </div>
              <div className="drive-modal-body">
                <div className="drive-modal-label">
                  <span>{dialog.kind === "create" ? "文件夹名称" : "名称"}</span>
                  {dialog.kind === "create" ? (
                    <span className="drive-modal-where">位置：{crumbs[crumbs.length - 1]?.title}</span>
                  ) : null}
                </div>
                <input
                  autoFocus
                  className={dialog.error ? "is-error" : undefined}
                  placeholder={dialog.kind === "create" ? "请输入文件夹名称" : "请输入名称"}
                  value={dialog.name}
                  onChange={(event) =>
                    setDialog({ ...dialog, name: event.target.value, error: false })
                  }
                  onBlur={() => {
                    if (!dialog.name.trim()) setDialog({ ...dialog, error: true });
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") submitDialog();
                  }}
                />
                {dialog.error ? (
                  <div className="drive-modal-error">请输入{dialog.kind === "create" ? "文件夹名称" : "名称"}</div>
                ) : null}
              </div>
              <div className="drive-modal-foot">
                <button type="button" className="drive-ghost" onClick={() => setDialog(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="drive-primary"
                  disabled={!dialog.name.trim() || createFolderMutation.isPending || renameMutation.isPending}
                  onClick={submitDialog}
                >
                  {dialog.kind === "create" ? "创建" : "确定"}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
        : null}

      <FilePreviewModal file={previewFile} open={Boolean(previewFile)} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
