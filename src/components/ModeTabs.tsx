"use client";

export type ModeId = "compress" | "upscale" | "remove-bg";

const TABS: { id: ModeId; label: string; icon: string }[] = [
  { id: "compress", label: "壓縮", icon: "🗜️" },
  { id: "upscale", label: "AI 高清放大", icon: "🔍" },
  { id: "remove-bg", label: "去背", icon: "✂️" },
];

export default function ModeTabs({ active, onChange }: { active: ModeId; onChange: (m: ModeId) => void }) {
  return (
    <div
      role="tablist"
      aria-label="功能模式"
      className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-slate-800"
    >
      {TABS.map((t) => {
        const selected = t.id === active;
        return (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={selected}
            aria-controls={`panel-${t.id}`}
            type="button"
            onClick={() => onChange(t.id)}
            className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-sm font-medium transition sm:text-base ${
              selected
                ? "bg-white text-indigo-600 shadow dark:bg-slate-700 dark:text-indigo-300"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <span aria-hidden>{t.icon}</span>
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}
