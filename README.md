# 圖片工具箱（壓縮 · AI 高清放大 · AI 背景移除）

Next.js (App Router) + TypeScript + Tailwind CSS 的圖片工具 PWA。
**所有圖片處理都在瀏覽器內完成，圖片不會上傳到伺服器**（沒有任何處理圖片的 API route、沒有 API key、沒有資料庫）。

## 功能

| Tab | 說明 |
| --- | --- |
| 壓縮 | 品質／目標大小壓縮，透明圖預設輸出 WebP（保留透明），選 JPEG 會提示透明變白 |
| AI 高清放大 | 即將推出（已可接收去背結果） |
| 去背 | 快速模式 U2Netp／高品質模式 RMBG-1.4、批量、對比滑桿、邊緣微調、背景選項、PNG／JPG／ZIP 下載 |

### 去背技術

- **快速模式**：`@bunnio/rembg-web`（U2Netp）+ `onnxruntime-web`（WASM/CPU，顯示「此模式使用較快相容設定」）。模型 `public/models/u2netp.onnx`（約 4.4 MB，Apache-2.0）。
- **高品質模式**：`@huggingface/transformers` 的 `background-removal` pipeline + `briaai/RMBG-1.4`。優先 WebGPU（fp16／fp32），失敗或不支援時改用 WASM（q8，約 44 MB）。
  **授權：RMBG-1.4 僅限非商業用途，商用須向 BRIA 取得授權。**
- 推理在 **Web Worker**（`src/workers/backgroundRemovalWorker.ts`）執行；取消＝終止 Worker。
- 長邊 > 2048px：縮小後推理 → 遮罩放大回原圖尺寸 → 套用到原圖（`OffscreenCanvas`，不降低輸出解析度）。
- 模型以 **Cache Storage** 快取（U2Netp：`bg-removal-models-v1`；RMBG：`transformers-cache`），之後可離線使用。
- ONNX Runtime 的 WASM 檔放在 `public/ort`、`public/ort-hf`，不依賴 CDN。
- 調整 Feather／Threshold／擴張收縮只重新套用遮罩（`src/lib/mask.ts`），不重跑模型。

## 安裝與本地執行

```bash
npm install
npm run dev          # http://localhost:3000
npm run build && npm run start   # 正式版（Service Worker 只在 production 註冊）
```

套件（已安裝）：

```bash
npm install @bunnio/rembg-web onnxruntime-web @huggingface/transformers jszip
```

## 模型與 WASM 檔案

```bash
# U2Netp 模型（約 4.4 MB）
mkdir -p public/models
curl -L -o public/models/u2netp.onnx \
  https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx

# 由 node_modules 複製 ONNX Runtime WASM 到 public/（升級套件後需重跑）
node scripts/copy-ort-assets.mjs

# 重新產生 PWA 圖示（選用）
node scripts/generate-icons.mjs
```

> 升級 `onnxruntime-web` 或 `@huggingface/transformers` 後，請重跑 `copy-ort-assets.mjs`，WASM 版本必須與 JS 版本一致。

## 檔案結構

```
src/app/{layout,page}.tsx, globals.css
src/components/  AppShell, ModeTabs, ImageDropzone, ModelSelector, BackgroundRemovalPanel,
                 BackgroundRemovalSettings, BackgroundRemovalResultCard, CompareSlider,
                 CompressPanel, UpscalePanel, FaqSection, ThemeToggle, PwaRegister
src/lib/         backgroundRemoval, mask, format, modelLoader, models, errors, imageCanvas, compress, workerProtocol
src/workers/     backgroundRemovalWorker.ts
public/          manifest.json, sw.js, icons/, models/u2netp.onnx, ort/, ort-hf/
```

## Git／GitHub／Vercel

```bash
git init
git add .
git commit -m "feat: add in-browser AI background removal"
git branch -M main
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main

npm i -g vercel
vercel          # 預覽部署
vercel --prod   # 正式部署
```

## 部署後測試清單

- [ ] 手機／桌面開啟，深色／淺色切換正常，介面為繁體中文（香港）
- [ ] 去背 Tab：拖放、點擊選擇、貼上圖片皆可加入；GIF／PDF 會顯示「不支援檔案格式」
- [ ] 快速模式：處理完成、對比滑桿、下載 PNG（透明）、下載 JPG（白底）
- [ ] 高品質模式：首次顯示下載進度；第二次直接從快取載入
- [ ] DevTools → Network：處理圖片時沒有任何上傳請求（只有模型／WASM 的 GET）
- [ ] DevTools → Application → Cache Storage 有 `bg-removal-models-v1`、`transformers-cache`
- [ ] 離線（Network → Offline）重新整理後，已快取模型仍可去背
- [ ] 批量 3 張 → 「全部下載」得到 ZIP；處理中按「取消」可中止
- [ ] 調整 Threshold／Feather／收縮後預覽即時更新，且沒有重新載入模型
- [ ] 「壓縮此圖」→ 壓縮 Tab 已載入 PNG，目標大小壓縮正常，輸出 WebP；改選 JPEG 出現透明變白提示
- [ ] 「AI 高清放大」→ 切換到放大 Tab 顯示「即將推出」
- [ ] iOS Safari（16.4+）可完成快速模式；Lighthouse PWA 可安裝

## 已知限制

- RMBG-1.4 **非商業授權**；商用請改用其他模型或取得授權。
- 高品質模式：WASM 後備在手機上較慢（5–20 秒／張）；iOS 記憶體有限，建議用快速模式。
- iOS Safari 的 Canvas 面積上限約 16.7 MP，超過時輸出會自動縮小並提示。
- Safari 不支援 canvas WebP 編碼，壓縮會自動改用 PNG／JPEG 並提示。
- 需要 OffscreenCanvas／Web Worker（Safari 16.4+）。
- WASM 為單執行緒（未啟用 COOP/COEP 跨源隔離）。
- 邊緣微調使用簡單的形態學及盒狀模糊，非 guided-filter／matting。

## 效能優化建議

- 啟用 COOP/COEP（`Cross-Origin-Opener-Policy: same-origin`、`Cross-Origin-Embedder-Policy: credentialless`）以啟用 WASM 多執行緒。
- 預覽使用 ≤1400px 縮圖，下載才以全解析度渲染。
- 批量處理時改用快速模式；高品質模式建議在桌面 + WebGPU 使用。
- 可將 `public/models`、`public/ort*` 放到 CDN；已設定長期 `Cache-Control`。
