"use client";

import type { ReactNode } from "react";
import CompareSlider, { type PreviewBg } from "./CompareSlider";
import { formatBytes, formatDimensions, formatDuration } from "@/lib/format";
import { MODELS, STATUS_LABEL, type ItemStatus, type ModelId } from "@/lib/models";
import type { BackgroundOption, RefineParams } from "@/lib/mask";

export interface RemovalItem {
  id: string;
  file: File;
  name: string;
  width: number;
  height: number;
  size: number;
  originalUrl: string;
  status: ItemStatus;
  progress: number;
  message: string;
  error?: string;
  model?: ModelId;
  provider?: string;
  note?: string;
  elapsedMs?: number;
  params: RefineParams;
  previewUrl?: string;
  previewBusy?: boolean;
  output?: { width: number; height: number; bytes: number | null; downscaled: boolean };
}

export function StatusBadge({ status }: { status: ItemStatus }) {
  const color: Record<ItemStatus, string> = {
    waiting: "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300",
    "loading-model": "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
    processing: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
    done: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
    error: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300",
    cancelled: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
  };
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${color[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function ProgressBar({ value, indeterminate }: { value: number; indeterminate?: boolean }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : value}
      className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
    >
      {indeterminate ? (
        <div className="animate-indeterminate absolute inset-y-0 left-0 w-1/3 rounded-full bg-indigo-500" />
      ) : (
        <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${value}%` }} />
      )}
    </div>
  );
}

interface Props {
  item: RemovalItem;
  selectedModel: ModelId;
  background: BackgroundOption;
  previewBg: PreviewBg;
  settings: ReactNode;
  onCancel: () => void;
  onDownloadPng: () => void;
  onDownloadJpg: () => void;
  onCompress: () => void;
  onUpscale: () => void;
  onRerunModel: () => void;
  onRemove: () => void;
  downloading: boolean;
  /** whole queue is running */
  running: boolean;
}

export default function BackgroundRemovalResultCard({
  item,
  selectedModel,
  background,
  previewBg,
  settings,
  onCancel,
  onDownloadPng,
  onDownloadJpg,
  onCompress,
  onUpscale,
  onRerunModel,
  onRemove,
  downloading,
  running,
}: Props) {
  const model = MODELS[item.model ?? selectedModel];
  const active = item.status === "loading-model" || item.status === "processing";
  const expectedFormat = background.kind === "transparent" ? "PNG（透明背景）" : "PNG（純色背景）";

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/60 sm:p-5">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-base font-semibold" title={item.name}>
          {item.name}
        </h3>
        <StatusBadge status={item.status} />
        <button
          type="button"
          onClick={onRemove}
          disabled={active}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-700"
        >
          移除
        </button>
      </header>

      {/* Pre-processing info */}
      <dl className="mb-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        {[
          ["原圖尺寸", formatDimensions(item.width, item.height)],
          ["原檔案大小", formatBytes(item.size)],
          ["所選模型", model.label],
          ["預計輸出格式", expectedFormat],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-900/60">
            <dt className="text-slate-500 dark:text-slate-400">{k}</dt>
            <dd className="mt-0.5 font-medium">{v}</dd>
          </div>
        ))}
      </dl>

      {item.status === "waiting" && (
        <p className="text-sm text-slate-600 dark:text-slate-300">等待中：按「開始去背」即可處理。</p>
      )}

      {active && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{item.status === "loading-model" ? "載入模型中" : "處理中"}</span>
            <span className="tabular-nums text-slate-500 dark:text-slate-400">{item.progress}%</span>
          </div>
          <ProgressBar value={item.progress} indeterminate={item.status === "processing"} />
          <p className="text-xs text-slate-500 dark:text-slate-400">{item.message}</p>
          {item.model === "quality" && item.status === "loading-model" && (
            <p className="text-xs text-amber-700 dark:text-amber-300">高品質模式首次載入較慢，請保持此頁面開啟。</p>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40"
          >
            取消
          </button>
        </div>
      )}

      {(item.status === "error" || item.status === "cancelled") && (
        <div
          role="alert"
          className={`rounded-xl p-3 text-sm ${
            item.status === "error"
              ? "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
              : "bg-slate-100 text-slate-700 dark:bg-slate-700/50 dark:text-slate-200"
          }`}
        >
          {item.error ?? "已取消處理。"}
          <div className="mt-2">
            <button
              type="button"
              onClick={onRerunModel}
              disabled={running}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              重試
            </button>
          </div>
        </div>
      )}

      {item.status === "done" && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <CompareSlider
              beforeSrc={item.originalUrl}
              afterSrc={item.previewUrl ?? null}
              width={item.width}
              height={item.height}
              previewBg={previewBg}
              busy={item.previewBusy}
            />
            <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-900/60">
                <dt className="text-slate-500 dark:text-slate-400">輸出尺寸</dt>
                <dd className="mt-0.5 font-medium">
                  {item.output ? formatDimensions(item.output.width, item.output.height) : "計算中…"}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-900/60">
                <dt className="text-slate-500 dark:text-slate-400">輸出檔案大小（PNG）</dt>
                <dd className="mt-0.5 font-medium">
                  {item.output?.bytes != null ? formatBytes(item.output.bytes) : "計算中…"}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-900/60">
                <dt className="text-slate-500 dark:text-slate-400">處理時間</dt>
                <dd className="mt-0.5 font-medium">{item.elapsedMs ? formatDuration(item.elapsedMs) : "—"}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-900/60">
                <dt className="text-slate-500 dark:text-slate-400">運算後端</dt>
                <dd className="mt-0.5 font-medium">{item.provider === "webgpu" ? "WebGPU" : "WASM／CPU"}</dd>
              </div>
            </dl>
            {item.note && <p className="text-xs text-slate-500 dark:text-slate-400">ℹ️ {item.note}</p>}
            {item.output?.downscaled && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                ⚠️ 此裝置的畫布上限較低，輸出圖片已自動縮小以避免記憶體不足。
              </p>
            )}
            {Math.max(item.width, item.height) > 2048 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                原圖長邊超過 2048px：AI 辨識時已縮小，遮罩已放大回原圖尺寸並套用到原圖，輸出解析度不受影響。
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onDownloadPng}
                disabled={downloading}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-indigo-500 disabled:opacity-60"
              >
                下載 PNG
              </button>
              <button
                type="button"
                onClick={onDownloadJpg}
                disabled={downloading}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-60 dark:border-slate-600 dark:hover:bg-slate-700"
                title="JPG 不支援透明，透明背景會自動填上白色"
              >
                下載 JPG（白底）
              </button>
              <button
                type="button"
                onClick={onCompress}
                disabled={downloading}
                className="rounded-xl border border-emerald-400 px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
              >
                壓縮此圖
              </button>
              <button
                type="button"
                onClick={onUpscale}
                disabled={downloading}
                className="rounded-xl border border-violet-400 px-4 py-2 text-sm font-medium text-violet-700 hover:bg-violet-50 disabled:opacity-60 dark:border-violet-700 dark:text-violet-300 dark:hover:bg-violet-950/40"
              >
                AI 高清放大 <span className="ml-1 rounded-full bg-violet-100 px-1.5 py-0.5 text-[10px] dark:bg-violet-900/60">即將推出</span>
              </button>
              <button
                type="button"
                onClick={onRerunModel}
                disabled={running}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100 disabled:opacity-60 dark:border-slate-600 dark:hover:bg-slate-700"
                title="以目前所選模型重新辨識"
              >
                重新辨識
              </button>
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-900/50">{settings}</div>
        </div>
      )}
    </article>
  );
}
