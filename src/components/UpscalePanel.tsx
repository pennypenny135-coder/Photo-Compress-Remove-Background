"use client";

import { useEffect, useState } from "react";
import { formatBytes } from "@/lib/format";

interface Props {
  /** File handed over from the background-removal tab */
  inbox: File | null;
}

export default function UpscalePanel({ inbox }: Props) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!inbox) return;
    const u = URL.createObjectURL(inbox);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [inbox]);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h2 className="text-2xl font-bold sm:text-3xl">AI 高清放大</h2>
        <p className="text-slate-600 dark:text-slate-300">在本機瀏覽器內放大圖片，圖片不會上傳。</p>
      </header>

      <div className="rounded-2xl border border-violet-200 bg-violet-50 p-5 text-sm text-violet-900 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200">
        <p className="text-base font-semibold">🚧 即將推出</p>
        <p className="mt-1">AI 高清放大功能仍在開發中。去背後的透明 PNG 已預先接入此處，功能推出後即可直接放大。</p>
      </div>

      {inbox && url && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800/60">
          <h3 className="text-sm font-semibold">已接收來自「去背」的圖片</h3>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="待放大圖片" className="checkerboard mx-auto max-h-80 rounded-lg object-contain" />
          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            {inbox.name}・{formatBytes(inbox.size)}・透明 PNG
          </p>
          <button
            type="button"
            disabled
            className="mx-auto block cursor-not-allowed rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white opacity-50"
          >
            開始放大（即將推出）
          </button>
        </div>
      )}
    </div>
  );
}
