"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface Props {
  onFiles: (files: File[]) => void;
  /** Listen for paste events (only enable on the visible tab) */
  listenPaste?: boolean;
  disabled?: boolean;
  buttonLabel?: string;
  hint?: string;
  accept?: string;
}

export default function ImageDropzone({
  onFiles,
  listenPaste = false,
  disabled = false,
  buttonLabel = "選擇圖片",
  hint = "拖放圖片到這裡、點擊選擇，或直接貼上（Ctrl／⌘ + V）。支援 JPG、PNG、WebP，可一次加入多張。",
  accept = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp",
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const emit = useCallback(
    (list: FileList | File[] | null | undefined) => {
      if (!list || disabled) return;
      const files = Array.from(list);
      if (files.length) onFiles(files);
    },
    [onFiles, disabled],
  );

  useEffect(() => {
    if (!listenPaste) return;
    function onPaste(e: ClipboardEvent) {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) {
        e.preventDefault();
        emit(files);
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [listenPaste, emit]);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        emit(e.dataTransfer.files);
      }}
      className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition sm:py-10 ${
        dragging
          ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40"
          : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800/60"
      } ${disabled ? "opacity-60" : ""}`}
    >
      <div className="text-4xl" aria-hidden>
        🖼️
      </div>
      <p className="max-w-md text-sm text-slate-600 dark:text-slate-300">{hint}</p>
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow transition hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed"
      >
        {buttonLabel}
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        onChange={(e) => {
          emit(e.target.files);
          e.target.value = ""; // allow re-selecting the same file
        }}
      />
    </div>
  );
}
