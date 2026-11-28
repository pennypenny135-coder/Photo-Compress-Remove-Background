"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import BackgroundRemovalResultCard, { ProgressBar, StatusBadge, type RemovalItem } from "./BackgroundRemovalResultCard";
import BackgroundRemovalSettings from "./BackgroundRemovalSettings";
import FaqSection from "./FaqSection";
import ImageDropzone from "./ImageDropzone";
import ModelSelector from "./ModelSelector";
import type { PreviewBg } from "./CompareSlider";
import {
  BackgroundRemovalClient,
  decodeImage,
  maskToSize,
  outputSize,
  previewSize,
  renderToBlob,
  supportsInWorkerInference,
  validateFile,
  type DecodedSource,
} from "@/lib/backgroundRemoval";
import { BgRemovalError, ERROR_MESSAGES, classifyError, type BgErrorCode } from "@/lib/errors";
import { baseName, formatBytes, uid, uniqueName } from "@/lib/format";
import { downloadBlob } from "@/lib/imageCanvas";
import { DEFAULT_REFINE, paramsKey, type BackgroundOption, type RefineParams } from "@/lib/mask";
import { isModelCached, clearModelCaches } from "@/lib/modelLoader";
import type { ModelId } from "@/lib/models";

interface MaskData {
  data: Uint8Array;
  width: number;
  height: number;
}
interface FullBlob {
  key: string;
  blob: Blob;
  width: number;
  height: number;
  downscaled: boolean;
}

const FATAL_CODES: BgErrorCode[] = ["model-download", "model-load", "wasm-fallback", "safari-compat", "webgpu-init"];

interface Props {
  /** whether this tab is visible (enables paste handling) */
  active: boolean;
  onSendToCompress: (file: File) => void;
  onSendToUpscale: (file: File) => void;
}

export default function BackgroundRemovalPanel({ active, onSendToCompress, onSendToUpscale }: Props) {
  const [model, setModel] = useState<ModelId>("fast");
  const [items, setItems] = useState<RemovalItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [background, setBackground] = useState<BackgroundOption>({ kind: "transparent", color: "#22c55e" });
  const [previewBg, setPreviewBg] = useState<PreviewBg>({ kind: "checker", color: "#fde68a" });
  const [running, setRunning] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [notices, setNotices] = useState<string[]>([]);
  const [cached, setCached] = useState<Record<ModelId, boolean>>({ fast: false, quality: false });
  const [preload, setPreload] = useState<{ model: ModelId; progress: number; message: string } | null>(null);
  const [tick, setTick] = useState(0);

  // refs for async code
  const itemsRef = useRef<RemovalItem[]>([]);
  const modelRef = useRef<ModelId>(model);
  const backgroundRef = useRef<BackgroundOption>(background);
  const runningRef = useRef(false);
  const cancelRequested = useRef(false);
  const clientRef = useRef<BackgroundRemovalClient | null>(null);
  const masks = useRef(new Map<string, MaskData>());
  const previewAlphas = useRef(new Map<string, { alpha: Uint8Array; w: number; h: number }>());
  const sources = useRef(new Map<string, DecodedSource>());
  const fullBlobs = useRef(new Map<string, FullBlob>());
  const fullAlpha = useRef<{ id: string; w: number; h: number; alpha: Uint8Array } | null>(null);
  const previewSeq = useRef(0);
  const outputSeq = useRef(0);

  useEffect(() => {
    modelRef.current = model;
  }, [model]);
  useEffect(() => {
    backgroundRef.current = background;
  }, [background]);

  const updateItems = useCallback((fn: (prev: RemovalItem[]) => RemovalItem[]) => {
    itemsRef.current = fn(itemsRef.current);
    setItems(itemsRef.current);
  }, []);

  const patch = useCallback(
    (id: string, p: Partial<RemovalItem> | ((it: RemovalItem) => Partial<RemovalItem>)) => {
      updateItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...(typeof p === "function" ? p(it) : p) } : it)));
    },
    [updateItems],
  );

  const refreshCached = useCallback(async () => {
    const [fast, quality] = await Promise.all([isModelCached("fast"), isModelCached("quality")]);
    setCached({ fast, quality });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshCached();
  }, [refreshCached]);

  // cleanup on unmount
  useEffect(() => {
    const srcs = sources.current;
    return () => {
      clientRef.current?.dispose();
      itemsRef.current.forEach((it) => {
        URL.revokeObjectURL(it.originalUrl);
        if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
      });
      srcs.forEach((s) => s.close());
      srcs.clear();
    };
  }, []);

  // ---------------------------------------------------------------------------------------
  // Heavy-resource helpers
  // ---------------------------------------------------------------------------------------
  const getSource = useCallback(async (id: string, file: File): Promise<DecodedSource> => {
    const map = sources.current;
    const hit = map.get(id);
    if (hit) {
      map.delete(id);
      map.set(id, hit); // LRU touch
      return hit;
    }
    const s = await decodeImage(file);
    map.set(id, s);
    while (map.size > 3) {
      const oldest = map.keys().next().value as string;
      map.get(oldest)?.close();
      map.delete(oldest);
    }
    return s;
  }, []);

  const releaseItem = useCallback((id: string) => {
    masks.current.delete(id);
    previewAlphas.current.delete(id);
    fullBlobs.current.delete(id);
    if (fullAlpha.current?.id === id) fullAlpha.current = null;
    sources.current.get(id)?.close();
    sources.current.delete(id);
  }, []);

  const getFullBlob = useCallback(
    async (it: RemovalItem, format: "png" | "jpeg"): Promise<FullBlob> => {
      const bg = backgroundRef.current;
      const key = paramsKey(it.params, bg, format);
      const hit = fullBlobs.current.get(it.id);
      if (hit && hit.key === key) return hit;
      const mask = masks.current.get(it.id);
      if (!mask) throw new BgRemovalError("unknown", "mask missing");
      const out = outputSize(it.width, it.height);
      const src = await getSource(it.id, it.file);
      let fa = fullAlpha.current;
      if (!fa || fa.id !== it.id || fa.w !== out.width || fa.h !== out.height) {
        fa = { id: it.id, w: out.width, h: out.height, alpha: maskToSize(mask, out.width, out.height) };
        fullAlpha.current = fa;
      }
      const blob = await renderToBlob({
        source: src.source,
        alpha: fa.alpha,
        width: out.width,
        height: out.height,
        fullWidth: out.width,
        params: it.params,
        background: bg,
        format,
        quality: 0.95,
      });
      const result: FullBlob = { key, blob, width: out.width, height: out.height, downscaled: out.downscaled };
      fullBlobs.current.delete(it.id);
      fullBlobs.current.set(it.id, result);
      while (fullBlobs.current.size > 3) {
        fullBlobs.current.delete(fullBlobs.current.keys().next().value as string);
      }
      return result;
    },
    [getSource],
  );

  const showError = useCallback((e: unknown) => {
    const code = e instanceof BgRemovalError ? e.code : classifyError(e);
    if (e instanceof BgRemovalError && e.detail) console.warn("[bg-removal]", code, e.detail);
    setNotices((n) => [...n, ERROR_MESSAGES[code]]);
  }, []);

  // ---------------------------------------------------------------------------------------
  // Adding files
  // ---------------------------------------------------------------------------------------
  const addFiles = useCallback(
    async (files: File[]) => {
      const errs: string[] = [];
      for (const f of files) {
        try {
          validateFile(f);
          const d = await decodeImage(f);
          const { width, height } = d;
          d.close();
          const item: RemovalItem = {
            id: uid(),
            file: f,
            name: f.name || "image.png",
            width,
            height,
            size: f.size,
            originalUrl: URL.createObjectURL(f),
            status: "waiting",
            progress: 0,
            message: "",
            params: { ...DEFAULT_REFINE[modelRef.current] },
          };
          updateItems((prev) => [...prev, item]);
          setActiveId((cur) => cur ?? item.id);
        } catch (e) {
          const code = e instanceof BgRemovalError ? e.code : classifyError(e);
          errs.push(`${f.name || "（未命名）"}：${ERROR_MESSAGES[code === "unknown" ? "corrupt-image" : code]}`);
        }
      }
      setNotices(errs);
    },
    [updateItems],
  );

  // ---------------------------------------------------------------------------------------
  // Processing queue (sequential)
  // ---------------------------------------------------------------------------------------
  const startProcessing = useCallback(async () => {
    if (runningRef.current) return;
    const existing = clientRef.current;
    if (existing?.busy) {
      setNotices(["模型正在下載中，請稍候完成後再開始。"]);
      return;
    }
    if (!supportsInWorkerInference()) {
      setNotices([ERROR_MESSAGES["safari-compat"]]);
      return;
    }
    runningRef.current = true;
    cancelRequested.current = false;
    setRunning(true);
    setNotices([]);

    updateItems((prev) =>
      prev.map((it) =>
        it.status === "error" || it.status === "cancelled"
          ? { ...it, status: "waiting", error: undefined, progress: 0, message: "" }
          : it,
      ),
    );
    const client = (clientRef.current ??= new BackgroundRemovalClient());
    const modelNow = modelRef.current;

    try {
      for (;;) {
        const next = itemsRef.current.find((i) => i.status === "waiting");
        if (!next || cancelRequested.current) break;
        patch(next.id, {
          status: "loading-model",
          progress: 0,
          message: "準備中…",
          model: modelNow,
          error: undefined,
          previewUrl: undefined,
        });
        try {
          const r = await client.run(next.id, next.file, modelNow, (phase, progress, message) =>
            patch(next.id, { status: phase, progress, message }),
          );
          masks.current.set(next.id, { data: r.mask, width: r.width, height: r.height });
          previewAlphas.current.delete(next.id);
          fullBlobs.current.delete(next.id);
          if (fullAlpha.current?.id === next.id) fullAlpha.current = null;
          patch(next.id, {
            status: "done",
            progress: 100,
            message: "完成",
            provider: r.provider,
            note: r.note,
            elapsedMs: r.elapsedMs,
            params: { ...DEFAULT_REFINE[modelNow] },
            output: undefined,
          });
          setActiveId((cur) => {
            const c = itemsRef.current.find((i) => i.id === cur);
            return c && c.status === "done" ? cur : next.id;
          });
        } catch (e) {
          const code = e instanceof BgRemovalError ? e.code : classifyError(e);
          if (e instanceof BgRemovalError && e.detail) console.warn("[bg-removal]", code, e.detail);
          if (code === "cancelled") {
            patch(next.id, { status: "cancelled", progress: 0, message: "", error: ERROR_MESSAGES.cancelled });
            break;
          }
          patch(next.id, { status: "error", progress: 0, message: "", error: ERROR_MESSAGES[code] });
          if (FATAL_CODES.includes(code)) break;
        }
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
      void refreshCached();
    }
  }, [patch, updateItems, refreshCached]);

  const cancel = useCallback(() => {
    cancelRequested.current = true;
    clientRef.current?.cancel();
  }, []);

  const rerun = useCallback(
    (id: string) => {
      releaseItem(id);
      patch(id, (it) => {
        if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
        return { status: "waiting", previewUrl: undefined, output: undefined, error: undefined, progress: 0, message: "" };
      });
      void startProcessing();
    },
    [patch, releaseItem, startProcessing],
  );

  const removeItem = useCallback(
    (id: string) => {
      const it = itemsRef.current.find((i) => i.id === id);
      if (!it) return;
      URL.revokeObjectURL(it.originalUrl);
      if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
      releaseItem(id);
      updateItems((prev) => prev.filter((i) => i.id !== id));
      setActiveId((cur) => (cur === id ? (itemsRef.current[0]?.id ?? null) : cur));
    },
    [releaseItem, updateItems],
  );

  const resetAll = useCallback(() => {
    cancelRequested.current = true;
    clientRef.current?.cancel();
    itemsRef.current.forEach((it) => {
      URL.revokeObjectURL(it.originalUrl);
      if (it.previewUrl) URL.revokeObjectURL(it.previewUrl);
      releaseItem(it.id);
    });
    updateItems(() => []);
    setActiveId(null);
    setNotices([]);
    setBackground({ kind: "transparent", color: "#22c55e" });
    setPreviewBg({ kind: "checker", color: "#fde68a" });
    setPreload(null);
  }, [releaseItem, updateItems]);

  // ---------------------------------------------------------------------------------------
  // Preload / cache management
  // ---------------------------------------------------------------------------------------
  const handlePreload = useCallback(
    async (m: ModelId) => {
      if (runningRef.current || preload) return;
      if (!supportsInWorkerInference()) {
        setNotices([ERROR_MESSAGES["safari-compat"]]);
        return;
      }
      const client = (clientRef.current ??= new BackgroundRemovalClient());
      setPreload({ model: m, progress: 0, message: "準備中" });
      setNotices([]);
      try {
        await client.preload(uid(), m, (_phase, progress, message) => setPreload({ model: m, progress, message }));
      } catch (e) {
        if (!(e instanceof BgRemovalError && e.code === "cancelled")) showError(e);
      } finally {
        setPreload(null);
        void refreshCached();
      }
    },
    [preload, refreshCached, showError],
  );

  const handleClearCache = useCallback(async () => {
    if (!window.confirm("確定要清除已下載的模型？之後使用需要重新下載。")) return;
    await clearModelCaches();
    clientRef.current?.dispose();
    clientRef.current = null;
    void refreshCached();
  }, [refreshCached]);

  // ---------------------------------------------------------------------------------------
  // Preview + output-info rendering for the active item
  // ---------------------------------------------------------------------------------------
  const activeItem = useMemo(() => items.find((i) => i.id === activeId) ?? null, [items, activeId]);
  const aId = activeItem?.id;
  const aDone = activeItem?.status === "done";
  const feather = activeItem?.params.feather;
  const threshold = activeItem?.params.threshold;
  const shift = activeItem?.params.shift;

  useEffect(() => {
    if (!aId || !aDone) return;
    const seq = ++previewSeq.current;
    const timer = setTimeout(async () => {
      const it = itemsRef.current.find((i) => i.id === aId);
      const mask = masks.current.get(aId);
      if (!it || !mask) return;
      patch(aId, { previewBusy: true });
      try {
        let pa = previewAlphas.current.get(aId);
        if (!pa) {
          const { width: pw, height: ph } = previewSize(it.width, it.height);
          pa = { alpha: maskToSize(mask, pw, ph), w: pw, h: ph };
          previewAlphas.current.set(aId, pa);
        }
        const src = await getSource(aId, it.file);
        const blob = await renderToBlob({
          source: src.source,
          alpha: pa.alpha,
          width: pa.w,
          height: pa.h,
          fullWidth: it.width,
          params: it.params,
          background: backgroundRef.current,
          format: "png",
        });
        if (seq !== previewSeq.current) return;
        const url = URL.createObjectURL(blob);
        patch(aId, (cur) => {
          if (cur.previewUrl) URL.revokeObjectURL(cur.previewUrl);
          return { previewUrl: url, previewBusy: false };
        });
      } catch (e) {
        patch(aId, { previewBusy: false });
        showError(e);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [aId, aDone, feather, threshold, shift, background.kind, background.color, tick, patch, getSource, showError]);

  useEffect(() => {
    if (!aId || !aDone) return;
    const seq = ++outputSeq.current;
    patch(aId, (cur) => (cur.output ? { output: { ...cur.output, bytes: null } } : {}));
    const timer = setTimeout(async () => {
      const it = itemsRef.current.find((i) => i.id === aId);
      if (!it) return;
      try {
        const full = await getFullBlob(it, "png");
        if (seq !== outputSeq.current) return;
        patch(aId, {
          output: { width: full.width, height: full.height, bytes: full.blob.size, downscaled: full.downscaled },
        });
      } catch (e) {
        if (seq === outputSeq.current) showError(e);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [aId, aDone, feather, threshold, shift, background.kind, background.color, tick, patch, getFullBlob, showError]);

  // ---------------------------------------------------------------------------------------
  // Downloads & hand-offs
  // ---------------------------------------------------------------------------------------
  const downloadOne = useCallback(
    async (it: RemovalItem, format: "png" | "jpeg") => {
      setDownloading(true);
      try {
        const full = await getFullBlob(it, format);
        downloadBlob(full.blob, `${baseName(it.name)}-nobg.${format === "png" ? "png" : "jpg"}`);
      } catch (e) {
        showError(e);
      } finally {
        setDownloading(false);
      }
    },
    [getFullBlob, showError],
  );

  const downloadAll = useCallback(async () => {
    const done = itemsRef.current.filter((i) => i.status === "done");
    if (!done.length) return;
    setDownloading(true);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const used = new Set<string>();
      for (const it of done) {
        const full = await getFullBlob(it, "png");
        zip.file(uniqueName(`${baseName(it.name)}-nobg.png`, used), full.blob);
      }
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      downloadBlob(blob, "background-removed.zip");
    } catch (e) {
      showError(e);
    } finally {
      setDownloading(false);
    }
  }, [getFullBlob, showError]);

  const makeFile = useCallback(
    async (it: RemovalItem): Promise<File | null> => {
      try {
        const full = await getFullBlob(it, "png");
        return new File([full.blob], `${baseName(it.name)}-nobg.png`, { type: "image/png" });
      } catch (e) {
        showError(e);
        return null;
      }
    },
    [getFullBlob, showError],
  );

  // ---------------------------------------------------------------------------------------
  // Settings handlers (active item)
  // ---------------------------------------------------------------------------------------
  const onParamsChange = useCallback(
    (p: RefineParams) => {
      if (aId) patch(aId, { params: p });
    },
    [aId, patch],
  );
  const onApplyToAll = useCallback(() => {
    const src = itemsRef.current.find((i) => i.id === aId);
    if (!src) return;
    updateItems((prev) => prev.map((it) => (it.status === "done" ? { ...it, params: { ...src.params } } : it)));
    fullBlobs.current.clear();
  }, [aId, updateItems]);

  const waitingCount = items.filter((i) => i.status === "waiting" || i.status === "error" || i.status === "cancelled").length;
  const doneCount = items.filter((i) => i.status === "done").length;
  const failedCount = items.filter((i) => i.status === "error").length;
  const supported = typeof window === "undefined" ? true : supportsInWorkerInference();

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h2 className="text-2xl font-bold sm:text-3xl">AI 背景移除</h2>
        <p className="text-slate-600 dark:text-slate-300">在本機瀏覽器內移除圖片背景，圖片不會上傳。</p>
        <p className="inline-flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span aria-hidden>🔒</span>
          <span>圖片只會在你的裝置內處理，不會上傳到伺服器。</span>
        </p>
      </header>

      {!supported && (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
          {ERROR_MESSAGES["safari-compat"]}
        </div>
      )}

      <ImageDropzone onFiles={addFiles} listenPaste={active} />

      {notices.length > 0 && (
        <div role="alert" className="space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
          {notices.map((n, i) => (
            <p key={i}>⚠️ {n}</p>
          ))}
          <button type="button" onClick={() => setNotices([])} className="text-xs underline">
            關閉
          </button>
        </div>
      )}

      <ModelSelector
        value={model}
        onChange={setModel}
        disabled={running}
        cached={cached}
        preload={preload}
        onPreload={handlePreload}
        onClearCache={handleClearCache}
      />

      {/* Action bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void startProcessing()}
          disabled={running || waitingCount === 0 || !!preload}
          className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {running ? "處理中…" : "開始去背"}
        </button>
        {running && (
          <button
            type="button"
            onClick={cancel}
            className="rounded-xl border border-red-300 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40"
          >
            取消
          </button>
        )}
        <button
          type="button"
          onClick={() => void downloadAll()}
          disabled={doneCount === 0 || downloading}
          className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700"
        >
          {downloading ? "打包中…" : `全部下載${doneCount > 0 ? `（${doneCount}）` : ""}`}
        </button>
        <button
          type="button"
          onClick={resetAll}
          disabled={items.length === 0 && !preload}
          className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700"
        >
          重設
        </button>
        {items.length > 0 && (
          <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">
            共 {items.length} 張・完成 {doneCount}
            {failedCount > 0 ? `・失敗 ${failedCount}` : ""}
          </span>
        )}
      </div>

      {/* Queue list */}
      {items.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="圖片清單">
          {items.map((it) => {
            const busy = it.status === "loading-model" || it.status === "processing";
            return (
              <li key={it.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(it.id)}
                  className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition ${
                    it.id === activeId
                      ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40"
                      : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.originalUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 object-cover dark:bg-slate-700" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="truncate text-sm font-medium">{it.name}</div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <StatusBadge status={it.status} />
                      <span>{formatBytes(it.size)}</span>
                    </div>
                    {busy && <ProgressBar value={it.progress} indeterminate={it.status === "processing"} />}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Active detail */}
      {activeItem && (
        <BackgroundRemovalResultCard
          item={activeItem}
          selectedModel={model}
          background={background}
          previewBg={previewBg}
          running={running}
          downloading={downloading}
          onCancel={cancel}
          onDownloadPng={() => void downloadOne(activeItem, "png")}
          onDownloadJpg={() => void downloadOne(activeItem, "jpeg")}
          onCompress={async () => {
            const f = await makeFile(activeItem);
            if (f) onSendToCompress(f);
          }}
          onUpscale={async () => {
            const f = await makeFile(activeItem);
            if (f) onSendToUpscale(f);
          }}
          onRerunModel={() => rerun(activeItem.id)}
          onRemove={() => removeItem(activeItem.id)}
          settings={
            <BackgroundRemovalSettings
              params={activeItem.params}
              onParamsChange={onParamsChange}
              background={background}
              onBackgroundChange={setBackground}
              previewBg={previewBg}
              onPreviewBgChange={setPreviewBg}
              onReapply={() => {
                fullBlobs.current.delete(activeItem.id);
                setTick((t) => t + 1);
              }}
              onResetParams={() => onParamsChange({ ...DEFAULT_REFINE[activeItem.model ?? model] })}
              onApplyToAll={onApplyToAll}
              canApplyToAll={doneCount > 1}
              applying={!!activeItem.previewBusy}
            />
          }
        />
      )}

      <FaqSection />
    </div>
  );
}
