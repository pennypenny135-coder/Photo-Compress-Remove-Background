"use client";

import { useCallback, useState } from "react";
import BackgroundRemovalPanel from "./BackgroundRemovalPanel";
import CompressPanel from "./CompressPanel";
import ModeTabs, { type ModeId } from "./ModeTabs";
import PwaRegister from "./PwaRegister";
import ThemeToggle from "./ThemeToggle";
import UpscalePanel from "./UpscalePanel";

export default function AppShell() {
  const [mode, setMode] = useState<ModeId>("remove-bg");
  const [compressInbox, setCompressInbox] = useState<File[]>([]);
  const [upscaleInbox, setUpscaleInbox] = useState<File | null>(null);

  const sendToCompress = useCallback((file: File) => {
    setCompressInbox((prev) => [...prev, file]);
    setMode("compress");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  const sendToUpscale = useCallback((file: File) => {
    setUpscaleInbox(file);
    setMode("upscale");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  const consumeCompress = useCallback(() => setCompressInbox([]), []);

  // All panels stay mounted so in-progress work survives tab switches.
  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-16 pt-4 sm:px-6">
      <PwaRegister />
      <div className="mb-4 flex items-center gap-3">
        <div className="flex-1 text-lg font-bold tracking-tight sm:text-xl">🖼️ 圖片工具箱</div>
        <ThemeToggle />
      </div>
      <ModeTabs active={mode} onChange={setMode} />

      <main className="mt-6">
        <section id="panel-compress" role="tabpanel" aria-labelledby="tab-compress" hidden={mode !== "compress"}>
          <CompressPanel active={mode === "compress"} inbox={compressInbox} onInboxConsumed={consumeCompress} />
        </section>
        <section id="panel-upscale" role="tabpanel" aria-labelledby="tab-upscale" hidden={mode !== "upscale"}>
          <UpscalePanel inbox={upscaleInbox} />
        </section>
        <section id="panel-remove-bg" role="tabpanel" aria-labelledby="tab-remove-bg" hidden={mode !== "remove-bg"}>
          <BackgroundRemovalPanel
            active={mode === "remove-bg"}
            onSendToCompress={sendToCompress}
            onSendToUpscale={sendToUpscale}
          />
        </section>
      </main>

      <footer className="mt-12 text-center text-xs text-slate-500 dark:text-slate-400">
        所有圖片處理均在你的瀏覽器內完成，圖片不會上傳到任何伺服器。
      </footer>
    </div>
  );
}
