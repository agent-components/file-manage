import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Empty, Spin, Tooltip } from "antd";
import { CloseOutlined, DownloadOutlined } from "@ant-design/icons";
import { formatFileSize, type FileListItem } from "@file-manage/shared";
import { FileTypeGlyph } from "@/components/ui";
import { DocxPreview } from "@/components/files/DocxPreview";
import { ImageZoomStage } from "@/components/files/ImageZoomStage";
import { createPreviewLink } from "@/services";
import { fetchFileBlob, previewKindOf, type PreviewKind } from "@/utils/preview";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { XlsxViewer } from "react-xlsx-viewer";
import "react-xlsx-viewer/styles.css";

type Props = {
  file: FileListItem | null;
  open: boolean;
  onClose: () => void;
};

marked.setOptions({ breaks: true, gfm: true });

/** react-xlsx-viewer / javascript-excel：OOXML（.xlsx/.xlsm）与 CSV；不支持二进制 .xls / .xlsb */
const UNSUPPORTED_SPREADSHEET_EXT = new Set(["xls", "xlsb"]);

/** docx-preview 仅支持 OOXML .docx；旧版二进制 .doc 不可预览 */
const UNSUPPORTED_DOCX_EXT = new Set(["doc"]);

function fileExt(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function FilePreviewModal({ file, open, onClose }: Props) {
  const alive = useRef(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<PreviewKind | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [markdownHtml, setMarkdownHtml] = useState("");
  const [rawText, setRawText] = useState<string | null>(null);
  const [spreadsheetSource, setSpreadsheetSource] = useState<Blob | null>(null);
  const [docxSource, setDocxSource] = useState<Blob | null>(null);
  const [htmlMode, setHtmlMode] = useState<"preview" | "source">("preview");

  useEffect(() => {
    if (!open || !file) return;

    let cancelled = false;
    let createdUrl: string | null = null;
    alive.current = true;

    const run = async () => {
      setLoading(true);
      setError(null);
      setMarkdownHtml("");
      setRawText(null);
      setObjectUrl(null);
      setMediaUrl(null);
      setSpreadsheetSource(null);
      setDocxSource(null);
      setHtmlMode("preview");

      const previewKind = previewKindOf(file.name, file.contentType);
      setKind(previewKind);
      if (!previewKind) {
        setError("该格式暂不支持预览");
        setLoading(false);
        return;
      }

      try {
        // 视频走嵌入地址，浏览器按 Range 边下边播，不必先把整段收进内存。
        if (previewKind === "video") {
          const link = await createPreviewLink(file.id);
          if (cancelled) return;
          setMediaUrl(`/api/embed/${encodeURIComponent(link.token)}/content`);
          setLoading(false);
          return;
        }

        const blob = await fetchFileBlob(file.id);
        if (cancelled) return;

        if (previewKind === "markdown" || previewKind === "text" || previewKind === "html") {
          const text = await blob.text();
          if (cancelled) return;
          setRawText(text);
          if (previewKind === "markdown") {
            const html = await marked.parse(text);
            if (cancelled) return;
            setMarkdownHtml(DOMPurify.sanitize(typeof html === "string" ? html : String(html)));
          }
        } else if (previewKind === "spreadsheet") {
          const ext = fileExt(file.name);
          if (UNSUPPORTED_SPREADSHEET_EXT.has(ext)) {
            createdUrl = URL.createObjectURL(blob);
            setObjectUrl(createdUrl);
            setError("该预览器不支持旧版 .xls / .xlsb，请下载后使用 Excel 打开");
            setLoading(false);
            return;
          }
          createdUrl = URL.createObjectURL(blob);
          setObjectUrl(createdUrl);
          setSpreadsheetSource(blob);
        } else if (previewKind === "docx") {
          const ext = fileExt(file.name);
          createdUrl = URL.createObjectURL(blob);
          setObjectUrl(createdUrl);
          const mime = (file.contentType || "").toLowerCase();
          if (UNSUPPORTED_DOCX_EXT.has(ext) || (ext !== "docx" && mime === "application/msword")) {
            setError("暂不支持预览旧版 .doc，请下载后使用 Word 打开");
            setLoading(false);
            return;
          }
          setDocxSource(blob);
        } else {
          createdUrl = URL.createObjectURL(blob);
          setObjectUrl(createdUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "预览失败");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      alive.current = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, file]);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  const onDownload = () => {
    if (!file) return;
    if (mediaUrl) {
      const anchor = document.createElement("a");
      anchor.href = `${mediaUrl}?download=1`;
      anchor.download = file.name;
      anchor.click();
      return;
    }
    if (objectUrl) {
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = file.name;
      anchor.click();
      return;
    }
    if (rawText != null) {
      const blob = new Blob([rawText], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file.name;
      anchor.click();
      URL.revokeObjectURL(url);
    }
  };

  if (!open || !file || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="file-preview-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`预览 ${file.name}`}
    >
      <button
        type="button"
        className="file-preview-backdrop"
        aria-label="关闭预览"
        onClick={onClose}
      />

      <div
        className={[
          "file-preview-shell",
          kind ? `is-${kind}` : "",
          kind === "html" && htmlMode === "source" ? "is-source" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <header className="file-preview-chrome">
          <div className="file-preview-chrome-left">
            <button
              type="button"
              className="file-preview-close"
              onClick={onClose}
              aria-label="关闭"
            >
              <CloseOutlined />
            </button>
            <div className="file-preview-identity">
              <span className="file-preview-glyph">
                <FileTypeGlyph name={file.name} kind="file" size={22} />
              </span>
              <div className="file-preview-titles" title={file.name}>
                <span className="file-preview-title">{file.name}</span>
                {file.size > 0 ? (
                  <>
                    <span className="file-preview-dot">·</span>
                    <span className="file-preview-size">{formatFileSize(file.size)}</span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className="file-preview-chrome-right">
            {kind === "html" ? (
              <div className="file-preview-mode" role="group" aria-label="查看方式">
                <button
                  type="button"
                  aria-pressed={htmlMode === "preview"}
                  onClick={() => setHtmlMode("preview")}
                >
                  预览
                </button>
                <button
                  type="button"
                  aria-pressed={htmlMode === "source"}
                  onClick={() => setHtmlMode("source")}
                >
                  源码
                </button>
              </div>
            ) : null}
            <Tooltip title="下载">
              <Button
                type="text"
                icon={<DownloadOutlined />}
                onClick={onDownload}
                disabled={loading || (!objectUrl && rawText == null && !mediaUrl)}
                aria-label="下载"
              />
            </Tooltip>
          </div>
        </header>

        <div className="file-preview-stage">
          <Spin spinning={loading} size="large">
            {error ? (
              <div className="file-preview-empty">
                <Empty description={error} />
              </div>
            ) : kind === "markdown" ? (
              <div className="file-preview-reader">
                <article
                  className="file-preview-paper"
                  // 用户自有文件；markdown 渲染结果放在受控容器里
                  dangerouslySetInnerHTML={{ __html: markdownHtml }}
                />
              </div>
            ) : kind === "html" && htmlMode === "preview" ? (
              <iframe
                className="file-preview-html"
                title={file.name}
                // 独立源执行页面脚本，不能读到本站登录态
                sandbox="allow-scripts allow-popups allow-forms allow-modals"
                referrerPolicy="no-referrer"
                srcDoc={rawText ?? ""}
              />
            ) : kind === "text" || kind === "html" ? (
              <div className="file-preview-code-wrap">
                <pre className="file-preview-code">
                  <code>{rawText ?? ""}</code>
                </pre>
              </div>
            ) : kind === "spreadsheet" && spreadsheetSource ? (
              <div className="file-preview-xlsx">
                <XlsxViewer
                  source={spreadsheetSource}
                  className="file-preview-xlsx-viewer"
                  style={{ height: "100%", width: "100%" }}
                  aria-label={`表格预览 ${file.name}`}
                />
              </div>
            ) : kind === "docx" && docxSource ? (
              <DocxPreview source={docxSource} />
            ) : kind === "image" && objectUrl ? (
              <ImageZoomStage src={objectUrl} alt={file.name} />
            ) : kind === "pdf" && objectUrl ? (
              <iframe className="file-preview-pdf" title={file.name} src={objectUrl} />
            ) : kind === "video" && mediaUrl ? (
              <div className="file-preview-video-stage">
                <video
                  className="file-preview-video"
                  src={mediaUrl}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => {
                    if (alive.current) {
                      setError("浏览器无法播放该视频，请下载后使用本地播放器打开");
                    }
                  }}
                />
              </div>
            ) : (
              <div className="file-preview-empty" />
            )}
          </Spin>
        </div>
      </div>
    </div>,
    document.body
  );
}
