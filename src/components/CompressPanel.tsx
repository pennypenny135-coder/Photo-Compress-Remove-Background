"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ImageDropzone from "./ImageDropzone";
import { compressImage, extForMime, type CompressFormat, type CompressResult } from "@/lib/compress";
import { baseName, formatBytes, formatDimensions, uid, uniqueName } from "@/lib/format";
import { ERROR_MESSAGES, BgRemovalError, classifyError } from "@/lib/errors";
import { downloadBlob } from "@/lib/imageCanvas";
import { validateFile } from "@/lib/backgroundRemoval";

interface Item {
  id: string;
  file: File;
  originalUrl: string;
  status: "waiting" | "working" | "done" | "error";
  result?: CompressResult;
  resultUrl?: string;
  error?: string;
}

interface Props {
  active: boolean;
  /** Files handed over from the background-removal tab */
  inbox: File[];
  onInboxConsumed: () => void;
}

export default function CompressPanel({ active, inbox, onInboxConsumed }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [format, setFormat] = useState<CompressFormat>("auto");
  const [quality, setQuality] = useState(80);
  const [useTarget, setUseTarget] = useState(false);
  const [targetKB, setTargetKB] = useState(200);
  const [maxEdge, setMaxEdge] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notices, setNotices] = useState<string[]>([]);
  const itemsRef = useRef<Item[]>([]);
  const settingsRef = useRef({ format, quality, useTarget, targetKB, maxEdge });

  useEffect(() => {
    settingsRef.current = { format, quality, useTarget, targetKB, maxEdge };
  }, [format, quality, useTarget, targetKB, maxEdge]);

  const update = useCallback((fn: (p: Item[]) => Item[]) => {
    itemsRef.current = fn(itemsRef.current);
    setItems(itemsRef.current);
  }, []);

  const addFiles = useCallback(
    (files: File[]) => {
      const errs: string[] = [];
      for (const f of files) {
        try {
          validateFile(f);
          update((p) => [...p, { id: uid(), file: f, originalUrl: URL.createObjectURL(f), status: "waiting" }]);
        } catch (e) {
          const code = e instanceof BgRemovalError ? e.code : classifyError(e);
          errs.push(`${f.name}：${ERROR_MESSAGES[code]}`);
        }
      }
      setNotices(errs);
    },
    [update],
  );

  // Receive files from other tabs
  useEffect(() => {
    if (inbox.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      addFiles(inbox);
      onInboxConsumed();
    }
  }, [inbox, addFiles, onInboxConsumed]);

  useEffect(
    () => () => {
      itemsRef.current.forEach((i) => {
        URL.revokeObjectURL(i.originalUrl);
        if (i.resultUrl) URL.revokeObjectURL(i.resultUrl);
      });
    },
    [],
  );

  async function compressAll() {
    setBusy(true);
    const s = settingsRef.current;
    for (const it of itemsRef.current.filter((i) => i.status !== "done")) {
      update((p) => p.map((i) => (i.id === it.id ? { ...i, status: "working", error: undefined } : i)));
      try {
        const result = await compressImage(it.file, {
          format: s.format,
          quality: s.quality / 100,
          targetBytes: s.useTarget ? s.targetKB * 1024 : undefined,
          maxEdge: s.maxEdge || undefined,
        });
        const url = URL.createObjectURL(result.blob);
        update((p) => p.map((i) => (i.id === it.id ? { ...i, status: "done", result, resultUrl: url } : i)));
      } catch (e) {
        const code = e instanceof BgRemovalError ? e.code : classifyError(e);
        update((p) =>
          p.map((i) =>
            i.id === it.id
              ? { ...i, status: "error", error: ERROR_MESSAGES[code === "unknown" ? "corrupt-image" : code] }
              : i,
          ),
        );
      }
    }
    setBusy(false);
  }

  function remove(id: string) {
    const it = itemsRef.current.find((i) => i.id === id);
    if (it) {
      URL.revokeObjectURL(it.originalUrl);
      if (it.resultUrl) URL.revokeObjectURL(it.resultUrl);
    }
    update((p) => p.filter((i) => i.id !== id));
  }

  function recompress() {
    itemsRef.current.forEach((i) => i.resultUrl && URL.revokeObjectURL(i.resultUrl));
    update((p) => p.map((i) => ({ ...i, status: "waiting", result: undefined, resultUrl: undefined })));
    void compressAll();
  }

  function reset() {
    itemsRef.current.forEach((i) => {
      URL.revokeObjectURL(i.originalUrl);
      if (i.resultUrl) URL.revokeObjectURL(i.resultUrl);
    });
    update(() => []);
    setNotices([]);
  }

  async function downloadAll() {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const used = new Set<string>();
    for (const it of itemsRef.current) {
      if (it.result) zip.file(uniqueName(`${baseName(it.file.name)}-compressed.${extForMime(it.result.mime)}`, used), it.result.blob);
    }
    downloadBlob(await zip.generateAsync({ type: "blob", compression: "STORE" }), "compressed-images.zip");
  }

  const jpegWithAlphaHint =
    format === "jpeg" && items.some((i) => i.file.type === "image/png" || i.file.type === "image/webp");
  const doneCount = items.filter((i) => i.status === "done").length;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h2 className="text-2xl font-bold sm:text-3xl">圖片壓縮</h2>
        <p className="text-slate-600 dark:text-slate-300">在本機瀏覽器內壓縮圖片，圖片不會上傳。支援目標大小壓縮。</p>
      </header>

      <ImageDropzone onFiles={addFiles} listenPaste={active} />

      {notices.length > 0 && (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
          {notices.map((n, i) => (
            <p key={i}>⚠️ {n}</p>
          ))}
        </div>
      )}

      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/60 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="font-medium">輸出格式</span>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as CompressFormat)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-900"
          >
            <option value="auto">自動（透明圖 → WebP，其他 → JPEG）</option>
            <option value="webp">WebP（保留透明）</option>
            <option value="jpeg">JPEG（透明會變白色）</option>
            <option value="png">PNG（無損，保留透明）</option>
          </select>
        </label>
        <label className={`space-y-1 text-sm ${format === "png" ? "opacity-50" : ""}`}>
          <span className="font-medium">品質：{quality}%</span>
          <input
            type="range"
            min={10}
            max={100}
            value={quality}
            disabled={format === "png" || useTarget}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="h-6 w-full"
          />
        </label>
        <div className="space-y-1 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={useTarget} onChange={(e) => setUseTarget(e.target.checked)} />
            目標大小壓縮
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={10}
              max={20000}
              value={targetKB}
              disabled={!useTarget}
              onChange={(e) => setTargetKB(Math.max(10, Number(e.target.value) || 10))}
              className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-2 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900"
            />
            <span>KB 以內</span>
          </div>
        </div>
        <label className="space-y-1 text-sm">
          <span className="font-medium">最大長邊（0 = 保持原尺寸）</span>
          <input
            type="number"
            min={0}
            max={16000}
            value={maxEdge}
            onChange={(e) => setMaxEdge(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-900"
          />
        </label>
        {jpegWithAlphaHint && (
          <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 sm:col-span-2">
            ⚠️ JPEG 不支援透明：如圖片有透明背景，輸出時會變成白色。建議改用 WebP 以保留透明。
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void compressAll()}
          disabled={busy || items.every((i) => i.status === "done") || items.length === 0}
          className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-indigo-500 disabled:opacity-50"
        >
          {busy ? "壓縮中…" : "開始壓縮"}
        </button>
        <button
          type="button"
          onClick={recompress}
          disabled={busy || doneCount === 0}
          className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700"
        >
          以新設定重新壓縮
        </button>
        <button
          type="button"
          onClick={() => void downloadAll()}
          disabled={doneCount === 0}
          className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700"
        >
          全部下載（ZIP）
        </button>
        <button
          type="button"
          onClick={reset}
          disabled={items.length === 0}
          className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700"
        >
          重設
        </button>
      </div>

      <ul className="space-y-3">
        {items.map((it) => (
          <li
            key={it.id}
            className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800/60 sm:flex-row sm:items-center"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={it.resultUrl ?? it.originalUrl}
              alt=""
              className="checkerboard h-20 w-20 shrink-0 rounded-lg object-contain"
            />
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <div className="truncate font-medium">{it.file.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                原檔 {formatBytes(it.file.size)}
                {it.result && (
                  <>
                    {" → "}
                    <strong className="text-emerald-600 dark:text-emerald-400">{formatBytes(it.result.blob.size)}</strong>
                    （{Math.round((1 - it.result.blob.size / it.file.size) * 100)}% ）・{formatDimensions(it.result.width, it.result.height)}・
                    {extForMime(it.result.mime).toUpperCase()}
                    {it.result.hasAlpha && it.result.mime !== "image/jpeg" ? "・保留透明" : ""}
                  </>
                )}
              </div>
              {it.status === "working" && <div className="text-xs text-sky-600 dark:text-sky-300">壓縮中…</div>}
              {it.error && <div className="text-xs text-red-600 dark:text-red-300">{it.error}</div>}
              {it.result?.warning && <div className="text-xs text-amber-700 dark:text-amber-300">⚠️ {it.result.warning}</div>}
            </div>
            <div className="flex gap-2">
              {it.result && (
                <button
                  type="button"
                  onClick={() =>
                    downloadBlob(it.result!.blob, `${baseName(it.file.name)}-compressed.${extForMime(it.result!.mime)}`)
                  }
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  下載
                </button>
              )}
              <button
                type="button"
                onClick={() => remove(it.id)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
              >
                移除
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
