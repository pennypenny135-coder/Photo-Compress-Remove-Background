export type BgErrorCode =
  | "unsupported-format"
  | "corrupt-image"
  | "model-download"
  | "model-load"
  | "webgpu-init"
  | "wasm-fallback"
  | "out-of-memory"
  | "safari-compat"
  | "too-large"
  | "cancelled"
  | "unknown";

export const ERROR_MESSAGES: Record<BgErrorCode, string> = {
  "unsupported-format": "不支援此檔案格式，請使用 JPG、JPEG、PNG 或 WebP。",
  "corrupt-image": "圖片可能已損壞或無法解碼，請換一張圖片再試。",
  "model-download": "模型下載失敗，請檢查網絡連線後重試（已下載的模型可離線使用）。",
  "model-load": "模型載入失敗，可嘗試重新整理頁面，或改用「快速模式」。",
  "webgpu-init": "WebGPU 初始化失敗，已嘗試改用 WASM。",
  "wasm-fallback": "WASM 後備模式也失敗，你的瀏覽器可能不支援，請改用最新版 Chrome、Edge 或 Safari。",
  "out-of-memory": "記憶體不足。請改用「快速模式」、縮小圖片，或關閉其他分頁後重試。",
  "safari-compat":
    "此瀏覽器（Safari／iOS）未完整支援所需功能（Web Worker／OffscreenCanvas）。請更新至 iOS／Safari 16.4 或以上，或改用 Chrome。",
  "too-large": "圖片尺寸過大，超出此裝置可處理的上限，請先縮小圖片。",
  cancelled: "已取消處理。",
  unknown: "發生未知錯誤，請重試。",
};

export class BgRemovalError extends Error {
  code: BgErrorCode;
  detail?: string;
  constructor(code: BgErrorCode, detail?: string) {
    super(ERROR_MESSAGES[code]);
    this.name = "BgRemovalError";
    this.code = code;
    this.detail = detail;
  }
}

/** Guess an error code from an arbitrary thrown value (used in worker and main thread). */
export function classifyError(err: unknown): BgErrorCode {
  if (err instanceof BgRemovalError) return err.code;
  const text = String((err as { message?: string })?.message ?? err ?? "").toLowerCase();
  if (
    text.includes("out of memory") ||
    text.includes("allocation") ||
    text.includes("invalid array length") ||
    text.includes("memory access out of bounds") ||
    text.includes("failed to allocate") ||
    (err instanceof RangeError && !text.includes("webgpu"))
  ) {
    return "out-of-memory";
  }
  if (
    text.includes("failed to fetch") ||
    text.includes("networkerror") ||
    text.includes("http error") ||
    text.includes("could not locate file") ||
    text.includes("load failed")
  ) {
    return "model-download";
  }
  if (text.includes("webgpu") || text.includes("gpu")) return "webgpu-init";
  if (text.includes("abort")) return "cancelled";
  return "unknown";
}
