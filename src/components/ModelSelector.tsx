"use client";

import { useEffect, useState } from "react";
import { MODELS, type ModelId } from "@/lib/models";

interface Props {
  value: ModelId;
  onChange: (m: ModelId) => void;
  disabled?: boolean;
  cached: Record<ModelId, boolean>;
  preload: { model: ModelId; progress: number; message: string } | null;
  onPreload: (m: ModelId) => void;
  onClearCache: () => void;
}

export default function ModelSelector({ value, onChange, disabled, cached, preload, onPreload, onClearCache }: Props) {
  const [webgpu, setWebgpu] = useState<boolean | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWebgpu(typeof navigator !== "undefined" && "gpu" in navigator);
  }, []);

  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">選擇模型</legend>
      <div className="grid gap-3 md:grid-cols-2">
        {(Object.keys(MODELS) as ModelId[]).map((id) => {
          const m = MODELS[id];
          const selected = value === id;
          const isPreloading = preload?.model === id;
          return (
            <label
              key={id}
              className={`flex cursor-pointer flex-col gap-2 rounded-2xl border p-4 text-sm transition ${
                selected
                  ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-500/30 dark:bg-indigo-950/40"
                  : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60"
              }`}
            >
              <div className="flex items-start gap-2">
                <input
                  type="radio"
                  name="bg-model"
                  className="mt-1"
                  checked={selected}
                  onChange={() => onChange(id)}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{m.label}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{m.name}</div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                    cached[id]
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                  }`}
                >
                  {cached[id] ? "已快取・可離線" : "未下載"}
                </span>
              </div>
              <dl className="grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1 text-xs">
                <dt className="text-slate-500 dark:text-slate-400">模型大小</dt>
                <dd>{m.size}</dd>
                <dt className="text-slate-500 dark:text-slate-400">適用情境</dt>
                <dd>{m.scenario}</dd>
                <dt className="text-slate-500 dark:text-slate-400">預計時間</dt>
                <dd>{m.eta}</dd>
                <dt className="text-slate-500 dark:text-slate-400">授權／商用</dt>
                <dd className={m.commercialOk ? "" : "font-medium text-amber-700 dark:text-amber-300"}>
                  {m.commercialOk ? "✅ " : "⚠️ "}
                  {m.license}
                </dd>
              </dl>
              {id === "quality" && (
                <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  ⏳ 首次載入較慢：{m.firstLoadNote}
                  {webgpu !== null && (
                    <>
                      <br />
                      {webgpu ? "偵測到 WebGPU，將優先使用 GPU 加速。" : "未偵測到 WebGPU，將使用 WASM（較慢）。"}
                    </>
                  )}
                </p>
              )}
              {id === "fast" && (
                <p className="rounded-lg bg-sky-50 p-2 text-xs text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                  ⚡ {m.firstLoadNote}
                </p>
              )}
              {!cached[id] && (
                <button
                  type="button"
                  disabled={!!preload || disabled}
                  onClick={(e) => {
                    e.preventDefault();
                    onPreload(id);
                  }}
                  className="self-start rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-700"
                >
                  {isPreloading ? `${preload?.message ?? "下載中…"}（${preload?.progress ?? 0}%）` : "預先下載模型（供離線使用）"}
                </button>
              )}
            </label>
          );
        })}
      </div>
      {(cached.fast || cached.quality) && (
        <button
          type="button"
          onClick={onClearCache}
          className="text-xs text-slate-500 underline hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
        >
          清除已快取的模型（釋放儲存空間）
        </button>
      )}
    </fieldset>
  );
}
