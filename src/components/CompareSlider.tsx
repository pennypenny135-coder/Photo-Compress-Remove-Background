"use client";

import { useCallback, useRef, useState } from "react";

export type PreviewBgKind = "checker" | "white" | "black" | "custom";
export interface PreviewBg {
  kind: PreviewBgKind;
  color: string;
}

export function previewBgStyle(bg: PreviewBg): { className: string; style?: React.CSSProperties } {
  switch (bg.kind) {
    case "white":
      return { className: "", style: { backgroundColor: "#ffffff" } };
    case "black":
      return { className: "", style: { backgroundColor: "#000000" } };
    case "custom":
      return { className: "", style: { backgroundColor: bg.color } };
    default:
      return { className: "checkerboard" };
  }
}

interface Props {
  beforeSrc: string;
  afterSrc: string | null;
  width: number;
  height: number;
  previewBg: PreviewBg;
  busy?: boolean;
}

export default function CompareSlider({ beforeSrc, afterSrc, width, height, previewBg, busy }: Props) {
  const [pos, setPos] = useState(50);
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const update = useCallback((clientX: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos(Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100)));
  }, []);

  const bg = previewBgStyle(previewBg);

  return (
    <div
      ref={ref}
      className="relative mx-auto w-full max-w-full touch-pan-y select-none overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
      style={{ aspectRatio: `${width} / ${height}`, maxHeight: "70vh" }}
      onPointerDown={(e) => {
        dragging.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        update(e.clientX);
      }}
      onPointerMove={(e) => dragging.current && update(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      {/* after (cutout) on selected background */}
      <div className={`absolute inset-0 ${bg.className}`} style={bg.style}>
        {afterSrc && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={afterSrc} alt="去背後" draggable={false} className="h-full w-full object-contain" />
        )}
      </div>
      {/* before (original) clipped */}
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={beforeSrc} alt="原圖" draggable={false} className="h-full w-full bg-slate-100 object-contain dark:bg-slate-800" />
      </div>

      <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">原圖</span>
      <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">去背後</span>

      {/* handle */}
      <div
        role="slider"
        tabIndex={0}
        aria-label="原圖與去背後對比"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setPos((p) => Math.max(0, p - 5));
          if (e.key === "ArrowRight") setPos((p) => Math.min(100, p + 5));
        }}
        className="absolute top-0 bottom-0 z-10 w-0.5 cursor-ew-resize bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.3)] outline-none focus-visible:bg-indigo-400"
        style={{ left: `${pos}%` }}
      >
        <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-slate-300 bg-white text-xs text-slate-700 shadow">
          ◀▶
        </div>
      </div>

      {busy && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/30 text-sm font-medium text-white">
          更新預覽中…
        </div>
      )}
    </div>
  );
}
