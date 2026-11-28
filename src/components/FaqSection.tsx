const FAQ: { q: string; a: string }[] = [
  {
    q: "去背後可以壓縮嗎？",
    a: "可以。去背完成後按「壓縮此圖」，透明 PNG 會自動傳入「壓縮」分頁，並支援目標大小壓縮。透明圖片預設輸出 WebP 以保留透明；如改選 JPEG，透明背景會變成白色。",
  },
  {
    q: "去背後可以 AI 放大嗎？",
    a: "去背結果可以傳入「AI 高清放大」分頁。放大功能目前顯示「即將推出」，推出後會直接沿用你的透明 PNG。",
  },
  {
    q: "點解 PNG 係透明背景？",
    a: "PNG 支援 alpha 通道（透明度），所以去背後的圖片可以保留透明背景，方便疊在任何顏色或設計上。JPG 不支援透明，所以下載 JPG 時會自動填上白色背景。",
  },
  {
    q: "模型會唔會下載到我的手機？",
    a: "會。模型只會下載一次並儲存在瀏覽器的 Cache Storage，之後可離線使用：快速模式（U2Netp）約 4.4 MB；高品質模式（RMBG-1.4）約 44–88 MB，建議使用 Wi-Fi。你可以隨時在模型選擇區按「清除已快取的模型」釋放空間。你的圖片不會被上傳，只有模型檔案會被下載。",
  },
];

export default function FaqSection() {
  return (
    <section aria-labelledby="faq-title" className="space-y-3 pt-4">
      <h3 id="faq-title" className="text-lg font-semibold">
        常見問題
      </h3>
      <div className="space-y-2">
        {FAQ.map((f) => (
          <details
            key={f.q}
            className="group rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800/60"
          >
            <summary className="cursor-pointer list-none text-sm font-medium marker:hidden">
              <span className="mr-2 inline-block transition group-open:rotate-90" aria-hidden>
                ▸
              </span>
              {f.q}
            </summary>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
