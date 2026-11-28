"use client";

import type { PreviewBg, PreviewBgKind } from "./CompareSlider";
import type { BackgroundKind, BackgroundOption, RefineParams } from "@/lib/mask";

interface Props {
  params: RefineParams;
  onParamsChange: (p: RefineParams) => void;
  background: BackgroundOption;
  onBackgroundChange: (b: BackgroundOption) => void;
  previewBg: PreviewBg;
  onPreviewBgChange: (b: PreviewBg) => void;
  onReapply: () => void;
  onResetParams: () => void;
  onApplyToAll: () => void;
  canApplyToAll: boolean;
  applying: boolean;
}

const BG_OPTIONS: { kind: BackgroundKind; label: string }[] = [
  { kind: "transparent", label: "透明" },
  { kind: "white", label: "白色" },
  { kind: "black", label: "黑色" },
  { kind: "custom", label: "自訂" },
];
const PREVIEW_OPTIONS: { kind: PreviewBgKind; label: string }[] = [
  { kind: "checker", label: "棋盤格" },
  { kind: "white", label: "白色" },
  { kind: "black", label: "黑色" },
  { kind: "custom", label: "自訂" },
];

function Segmented<T extends string>({
  options,
  value,
  onChange,
  name,
}: {
  options: { kind: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  name: string;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
      {options.map((o) => (
        <button
          key={o.kind}
          type="button"
          role="radio"
          aria-checked={value === o.kind}
          onClick={() => onChange(o.kind)}
          className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
            value === o.kind
              ? "bg-white text-indigo-600 shadow dark:bg-slate-700 dark:text-indigo-300"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  hint?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-slate-700 dark:text-slate-200">{label}</span>
        <span className="tabular-nums text-slate-500 dark:text-slate-400">
          {value > 0 && min < 0 ? "+" : ""}
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 h-6 w-full"
      />
      {hint && <div className="text-[11px] text-slate-500 dark:text-slate-400">{hint}</div>}
    </label>
  );
}

export default function BackgroundRemovalSettings({
  params,
  onParamsChange,
  background,
  onBackgroundChange,
  previewBg,
  onPreviewBgChange,
  onReapply,
  onResetParams,
  onApplyToAll,
  canApplyToAll,
  applying,
}: Props) {
  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">邊緣微調</h4>
        <Slider
          label="邊緣羽化 Feather"
          value={params.feather}
          min={0}
          max={10}
          step={0.5}
          unit=" px"
          hint="數值越大，邊緣越柔和"
          onChange={(feather) => onParamsChange({ ...params, feather })}
        />
        <Slider
          label="邊緣阈值 Threshold"
          value={params.threshold}
          min={0}
          max={100}
          hint="提高可去除邊緣殘影；0 = 保留半透明"
          onChange={(threshold) => onParamsChange({ ...params, threshold })}
        />
        <Slider
          label="前景擴張／收縮"
          value={params.shift}
          min={-10}
          max={10}
          unit=" px"
          hint="負數＝收縮（去除白邊），正數＝擴張"
          onChange={(shift) => onParamsChange({ ...params, shift })}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onReapply}
            disabled={applying}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            {applying ? "套用中…" : "重新處理（套用遮罩）"}
          </button>
          <button
            type="button"
            onClick={onResetParams}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
          >
            還原預設
          </button>
          {canApplyToAll && (
            <button
              type="button"
              onClick={onApplyToAll}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-700"
            >
              套用到全部圖片
            </button>
          )}
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          調整後只會重新套用遮罩，不會重新執行 AI 模型。
        </p>
      </section>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold">輸出背景</h4>
        <Segmented
          name="輸出背景"
          options={BG_OPTIONS}
          value={background.kind}
          onChange={(kind) => onBackgroundChange({ ...background, kind })}
        />
        {background.kind === "custom" && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="color"
              value={background.color}
              onChange={(e) => onBackgroundChange({ ...background, color: e.target.value })}
              className="h-8 w-12 cursor-pointer rounded border border-slate-300 bg-transparent dark:border-slate-600"
            />
            <span className="tabular-nums">{background.color.toUpperCase()}</span>
          </label>
        )}
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          預設為透明 PNG。下載 JPG 時，透明背景會自動填上白色。
        </p>
      </section>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold">預覽背景</h4>
        <Segmented
          name="預覽背景"
          options={PREVIEW_OPTIONS}
          value={previewBg.kind}
          onChange={(kind) => onPreviewBgChange({ ...previewBg, kind })}
        />
        {previewBg.kind === "custom" && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="color"
              value={previewBg.color}
              onChange={(e) => onPreviewBgChange({ ...previewBg, color: e.target.value })}
              className="h-8 w-12 cursor-pointer rounded border border-slate-300 bg-transparent dark:border-slate-600"
            />
            <span className="tabular-nums">{previewBg.color.toUpperCase()}</span>
          </label>
        )}
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          預覽背景只影響畫面顯示；若輸出背景為純色，預覽會直接顯示該顏色。
        </p>
      </section>
    </div>
  );
}
