import { useEffect, useRef, useState } from "react";
import { Empty, Spin } from "antd";
import { renderAsync } from "docx-preview";

type Props = {
  source: Blob;
  className?: string;
  /** 页面缩放。只改变呈现尺寸，不重新解析文档。 */
  zoom?: number;
};

export function DocxPreview({ source, className, zoom = 1 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    setLoading(true);
    setError(null);
    el.replaceChildren();

    void (async () => {
      try {
        await renderAsync(source, el, undefined, {
          className: "docx-preview-doc",
          inWrapper: true,
          breakPages: true,
          ignoreWidth: false,
          ignoreHeight: false,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
        });
        if (cancelled) {
          el.replaceChildren();
          return;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Word 预览失败");
          el.replaceChildren();
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      el.replaceChildren();
    };
  }, [source]);

  return (
    <div className={["file-preview-docx", className].filter(Boolean).join(" ")}>
      <Spin spinning={loading} size="large">
        {error ? (
          <div className="file-preview-empty">
            <Empty description={error} />
          </div>
        ) : null}
        <div
          ref={containerRef}
          className="file-preview-docx-host"
          hidden={Boolean(error)}
          aria-hidden={Boolean(error)}
          style={zoom === 1 ? undefined : { zoom }}
        />
      </Spin>
    </div>
  );
}
