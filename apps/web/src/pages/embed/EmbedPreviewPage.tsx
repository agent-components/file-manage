import { useEffect, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { Spin } from "antd";
import { DownloadOutlined, ZoomInOutlined, ZoomOutOutlined } from "@ant-design/icons";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { formatFileSize, type PreviewKind } from "@file-manage/shared";
import { DocxPreview } from "@/components/files/DocxPreview";
import { FileTypeGlyph } from "@/components/ui";
import { XlsxViewer } from "react-xlsx-viewer";
import "react-xlsx-viewer/styles.css";
import "@/styles/file-ui.css";

marked.setOptions({ breaks: true, gfm: true });

type EmbedMeta = {
  name: string;
  size: number;
  contentType: string | null;
  kind: PreviewKind | null;
  expiresAt: string;
};

type Phase = "loading" | "ready" | "error";

const UNSUPPORTED_SPREADSHEET = new Set(["xls", "xlsb"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "m4v", "ogv"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac"]);

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function mediaKindOf(name: string, contentType?: string | null): "video" | "audio" | null {
  const mime = (contentType || "").toLowerCase();
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  const ext = extOf(name);
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return null;
}

/**
 * 公开嵌入预览页：/embed/:token
 * 第三方只需 iframe 引入，不必自己实现 docx / xlsx 等文档渲染。
 */
export function EmbedPreviewPage() {
  const { token = "" } = useParams();
  const [meta, setMeta] = useState<EmbedMeta | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [markdownHtml, setMarkdownHtml] = useState("");
  const [docxSource, setDocxSource] = useState<Blob | null>(null);
  const [spreadsheetSource, setSpreadsheetSource] = useState<Blob | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [zoom, setZoom] = useState(1);

  const zoomIn = () => setZoom((value) => Math.min(2, Number((value + 0.25).toFixed(2))));
  const zoomOut = () => setZoom((value) => Math.max(0.5, Number((value - 0.25).toFixed(2))));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        zoomIn();
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomOut();
      } else if (event.key === "0") {
        event.preventDefault();
        setZoom(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!token) {
      setError("预览链接无效");
      setPhase("error");
      return;
    }

    let cancelled = false;

    const run = async () => {
      setPhase("loading");
      setError("");
      setZoom(1);
      setText("");
      setMarkdownHtml("");
      setDocxSource(null);
      setSpreadsheetSource(null);
      setUnsupported(false);

      const metaRes = await fetch(`/api/embed/${encodeURIComponent(token)}`);
      const metaBody = (await metaRes.json().catch(() => ({}))) as EmbedMeta & {
        message?: string;
      };
      if (!metaRes.ok) throw new Error(metaBody.message || "预览链接无效或已过期");
      if (cancelled) return;

      const info: EmbedMeta = {
        name: metaBody.name,
        size: metaBody.size,
        contentType: metaBody.contentType,
        kind: metaBody.kind,
        expiresAt: metaBody.expiresAt,
      };
      setMeta(info);

      const contentUrl = `/api/embed/${encodeURIComponent(token)}/content`;
      const mediaKind = mediaKindOf(info.name, info.contentType);

      // 图片 / PDF / 音视频交给浏览器直接流式加载，不必先下载成 Blob
      if (info.kind === "image" || info.kind === "pdf" || mediaKind) {
        setPhase("ready");
        return;
      }

      // 不支持预览的格式不必下载整个文件，直接给出下载入口
      if (!info.kind) {
        setUnsupported(true);
        setPhase("ready");
        return;
      }

      const contentRes = await fetch(contentUrl);
      if (!contentRes.ok) {
        const body = (await contentRes.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message || "文件加载失败");
      }
      const blob = await contentRes.blob();
      if (cancelled) return;

      if (info.kind === "markdown" || info.kind === "text") {
        const raw = await blob.text();
        if (cancelled) return;
        setText(raw);
        if (info.kind === "markdown") {
          const html = await marked.parse(raw);
          if (cancelled) return;
          setMarkdownHtml(DOMPurify.sanitize(typeof html === "string" ? html : String(html)));
        }
      } else if (info.kind === "spreadsheet") {
        if (UNSUPPORTED_SPREADSHEET.has(extOf(info.name))) {
          setUnsupported(true);
          setPhase("ready");
          return;
        }
        setSpreadsheetSource(blob);
      } else if (info.kind === "docx") {
        if (extOf(info.name) === "doc") {
          setUnsupported(true);
          setPhase("ready");
          return;
        }
        setDocxSource(blob);
      }

      setPhase("ready");
    };

    void run().catch((err) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : "预览失败");
      setPhase("error");
    });

    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (meta?.name) document.title = `${meta.name} · 文件预览`;
    return () => {
      document.title = "文件管理";
    };
  }, [meta?.name]);

  // 令牌在地址里，禁止把完整 URL 通过 Referer 泄露给外链资源
  useEffect(() => {
    const tag = document.createElement("meta");
    tag.name = "referrer";
    tag.content = "no-referrer";
    tag.dataset.embedReferrer = "1";
    document.head.appendChild(tag);
    return () => {
      tag.remove();
    };
  }, []);

  const contentUrl = `/api/embed/${encodeURIComponent(token)}/content`;
  const mediaKind = meta ? mediaKindOf(meta.name, meta.contentType) : null;
  const zoomable =
    phase === "ready" &&
    !unsupported &&
    !mediaKind &&
    Boolean(meta?.kind && ["image", "markdown", "text", "docx", "spreadsheet"].includes(meta.kind));

  const renderBody = () => {
    if (phase === "loading") {
      return (
        <div className="embed-loading">
          <Spin size="large" />
        </div>
      );
    }

    if (phase === "error") {
      return (
        <div className="embed-fallback">
          <div className="embed-notice">
            <span className="embed-notice-art">
              <FileTypeGlyph name="" kind="folder" size={64} />
            </span>
            <h2>无法预览</h2>
            <p>{error || "预览链接无效或已过期，请联系分享者重新生成。"}</p>
          </div>
        </div>
      );
    }

    if (!meta || unsupported) {
      return (
        <div className="embed-fallback">
          <div className="embed-notice">
            <span className="embed-notice-art">
              <FileTypeGlyph name={meta?.name ?? ""} kind="file" size={64} />
            </span>
            <h2>{meta?.name ?? "该文件"}</h2>
            <p>该格式暂不支持在线预览，下载后可使用本地应用打开。</p>
            <a className="embed-primary" href={`${contentUrl}?download=1`}>
              <DownloadOutlined /> 下载文件
            </a>
          </div>
        </div>
      );
    }

    if (mediaKind === "video") {
      return (
        <div className="embed-media-stage">
          <video className="embed-video" src={contentUrl} controls playsInline />
        </div>
      );
    }

    if (mediaKind === "audio") {
      return (
        <div className="embed-media-stage">
          <audio className="embed-audio" src={contentUrl} controls />
        </div>
      );
    }

    if (meta.kind === "image") {
      return (
        <div className="embed-image-stage">
          <img className="embed-image" src={contentUrl} alt={meta.name} />
        </div>
      );
    }

    if (meta.kind === "pdf") {
      return <iframe className="embed-pdf" title={meta.name} src={contentUrl} />;
    }

    if (meta.kind === "markdown") {
      return (
        <div className="embed-reader">
          <article
            className="file-preview-paper"
            dangerouslySetInnerHTML={{ __html: markdownHtml }}
          />
        </div>
      );
    }

    if (meta.kind === "text") {
      return (
        <div className="embed-code">
          <pre className="file-preview-code">
            <code>{text}</code>
          </pre>
        </div>
      );
    }

    if (meta.kind === "spreadsheet" && spreadsheetSource) {
      return (
        <div className="file-preview-xlsx">
          <XlsxViewer
            source={spreadsheetSource}
            className="file-preview-xlsx-viewer"
            style={{ height: "100%", width: "100%" }}
          />
        </div>
      );
    }

    if (meta.kind === "docx" && docxSource) {
      return <DocxPreview source={docxSource} />;
    }

    return null;
  };

  return (
    <div className="embed-page">
      <header className="embed-header">
        <div className="embed-identity">
          <span className="embed-glyph">
            <FileTypeGlyph name={meta?.name ?? ""} kind="file" size={18} />
          </span>
          <span className="embed-name" title={meta?.name}>
            {meta?.name ?? "文件预览"}
          </span>
          {meta && meta.size > 0 ? (
            <>
              <span className="embed-dot">·</span>
              <span className="embed-size">{formatFileSize(meta.size)}</span>
            </>
          ) : null}
        </div>

        {meta ? (
          <a
            className="embed-download"
            href={`${contentUrl}?download=1`}
            target="_blank"
            rel="noreferrer"
          >
            <DownloadOutlined />
            下载
          </a>
        ) : null}
      </header>

      <main className={`embed-body is-${mediaKind ?? meta?.kind ?? "unknown"}`}>
        {renderBody()}
      </main>
    </div>
  );
}
