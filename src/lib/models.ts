export type ModelId = "fast" | "quality";

export interface ModelInfo {
  id: ModelId;
  label: string;
  name: string;
  size: string;
  scenario: string;
  eta: string;
  license: string;
  commercialOk: boolean;
  firstLoadNote: string;
}

export const MODELS: Record<ModelId, ModelInfo> = {
  fast: {
    id: "fast",
    label: "快速模式（U2Netp）",
    name: "U2Netp（@bunnio/rembg-web · onnxruntime-web）",
    size: "約 4.4 MB",
    scenario: "手機及一般用途、人像／產品相、批量處理",
    eta: "每張約 1–3 秒（視裝置而定）",
    license: "Apache-2.0，可商用",
    commercialOk: true,
    firstLoadNote: "模型已隨網站提供並會快取，首次載入很快。此模式使用較快相容設定（WASM／CPU）。",
  },
  quality: {
    id: "quality",
    label: "高品質模式（RMBG-1.4）",
    name: "RMBG-1.4（Transformers.js · briaai/RMBG-1.4）",
    size: "約 44 MB（WASM）／約 88 MB（WebGPU）",
    scenario: "毛髮、半透明邊緣、複雜背景；效果優先",
    eta: "WebGPU 約 1–3 秒；WASM 約 5–20 秒（首次另加下載時間）",
    license: "BRIA RMBG-1.4 授權：僅限非商業用途，商用須向 BRIA 取得授權",
    commercialOk: false,
    firstLoadNote:
      "首次使用需從 Hugging Face 下載模型（約 44–88 MB），之後會儲存在瀏覽器 Cache Storage，可離線使用。建議使用 Wi-Fi。",
  },
};

export type ItemStatus =
  | "waiting"
  | "loading-model"
  | "processing"
  | "done"
  | "error"
  | "cancelled";

export const STATUS_LABEL: Record<ItemStatus, string> = {
  waiting: "等待中",
  "loading-model": "載入模型中",
  processing: "處理中",
  done: "完成",
  error: "失敗",
  cancelled: "已取消",
};

export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const ACCEPTED_EXT = [".jpg", ".jpeg", ".png", ".webp"] as const;
export const MAX_INFERENCE_EDGE = 2048;
