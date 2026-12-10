import { useEffect, useRef, useState } from "react";
import { Button, Tooltip } from "antd";
import { MinusOutlined, PlusOutlined, ExpandOutlined } from "@ant-design/icons";

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.25;

type Props = {
  src: string;
  alt: string;
};

type Transform = {
  zoom: number;
  x: number;
  y: number;
};

const INITIAL: Transform = { zoom: 1, x: 0, y: 0 };

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export function ImageZoomStage({ src, alt }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState<Transform>(INITIAL);
  const transformRef = useRef(transform);
  transformRef.current = transform;

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    setTransform(INITIAL);
  }, [src]);

  /** 以视口中心为原点，把屏幕坐标转成平移坐标系 */
  const toLocalPoint = (clientX: number, clientY: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return { x: 0, y: 0 };
    const rect = viewport.getBoundingClientRect();
    return {
      x: clientX - (rect.left + rect.width / 2),
      y: clientY - (rect.top + rect.height / 2),
    };
  };

  const zoomTo = (nextZoomRaw: number, centerClient?: { x: number; y: number }) => {
    setTransform((prev) => {
      const nextZoom = clampZoom(Number(nextZoomRaw.toFixed(3)));
      if (nextZoom === prev.zoom) return prev;

      // 精确回到 100% 时复位居中；缩小到 <100% 仍保留位置，可继续拖拽
      if (nextZoom === 1) {
        return { zoom: 1, x: 0, y: 0 };
      }

      if (!centerClient) {
        // 按钮缩放：保持画面中心不动
        return { ...prev, zoom: nextZoom };
      }

      const anchor = toLocalPoint(centerClient.x, centerClient.y);
      const ratio = nextZoom / prev.zoom;
      // 让锚点下的图像点在缩放后仍停在原处
      return {
        zoom: nextZoom,
        x: anchor.x - (anchor.x - prev.x) * ratio,
        y: anchor.y - (anchor.y - prev.y) * ratio,
      };
    });
  };

  const zoomBy = (delta: number, centerClient?: { x: number; y: number }) => {
    zoomTo(transformRef.current.zoom + delta, centerClient);
  };

  const zoomToRef = useRef(zoomTo);
  zoomToRef.current = zoomTo;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        zoomToRef.current(transformRef.current.zoom + ZOOM_STEP);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        zoomToRef.current(transformRef.current.zoom - ZOOM_STEP);
      } else if (event.key === "0") {
        event.preventDefault();
        setTransform(INITIAL);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const current = transformRef.current.zoom;
      // 用乘性缩放，滚轮手感更稳，减少位置漂移
      const factor = event.deltaY > 0 ? 1 / 1.12 : 1.12;
      zoomTo(current * factor, { x: event.clientX, y: event.clientY });
    };

    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, []);

  const reset = () => setTransform(INITIAL);

  const canPan = Math.abs(transform.zoom - 1) > 0.001;

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    // 放大或缩小后都允许拖拽平移；仅 100% 适配态锁定居中
    if (!canPan) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: transform.x,
      originY: transform.y,
    };
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setTransform((prev) => ({
      ...prev,
      x: drag.originX + (event.clientX - drag.startX),
      y: drag.originY + (event.clientY - drag.startY),
    }));
  };

  const endDrag = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  };

  const onDoubleClick = (event: React.MouseEvent) => {
    if (Math.abs(transform.zoom - 1) > 0.01) {
      reset();
      return;
    }
    zoomTo(2, { x: event.clientX, y: event.clientY });
  };

  const { zoom, x, y } = transform;

  return (
    <div className="file-preview-image">
      <div
        ref={viewportRef}
        className={[
          "file-preview-image-viewport",
          canPan ? "is-zoomable" : "",
          dragging ? "is-dragging" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={onDoubleClick}
      >
        <div
          className="file-preview-image-frame"
          style={{
            transform: `translate3d(${x}px, ${y}px, 0) scale(${zoom})`,
          }}
        >
          <img src={src} alt={alt} draggable={false} />
        </div>
      </div>

      <div className="file-preview-zoom-bar">
        <Tooltip title="缩小">
          <Button
            type="text"
            size="small"
            icon={<MinusOutlined />}
            disabled={zoom <= MIN_ZOOM}
            onClick={() => zoomBy(-ZOOM_STEP)}
            aria-label="缩小"
          />
        </Tooltip>
        <button type="button" className="file-preview-zoom-label" onClick={reset} title="重置缩放">
          {Math.round(zoom * 100)}%
        </button>
        <Tooltip title="放大">
          <Button
            type="text"
            size="small"
            icon={<PlusOutlined />}
            disabled={zoom >= MAX_ZOOM}
            onClick={() => zoomBy(ZOOM_STEP)}
            aria-label="放大"
          />
        </Tooltip>
        <Tooltip title="适应窗口">
          <Button type="text" size="small" icon={<ExpandOutlined />} onClick={reset} aria-label="适应窗口" />
        </Tooltip>
      </div>
    </div>
  );
}
