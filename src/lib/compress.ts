/** Client-side image compression (canvas based). Supports target file size and transparency-aware output. */
import { decodeImage } from "./backgroundRemoval";
import { canvasToBlob, createCanvas, get2d } from "./imageCanvas";

export type CompressFormat = "auto" | "webp" | "jpeg" | "png";

export interface CompressOptions {
  format: CompressFormat;
  /** 0.1–1 */
  quality: number;
  /** target size in bytes; when set the quality is searched automatically */
  targetBytes?: number;
  /** optional max long edge (px) */
  maxEdge?: number;
}

export interface CompressResult {
  blob: Blob;
  width: number;
  height: number;
  mime: string;
  quality: number;
  hasAlpha: boolean;
  warning?: string;
  reachedTarget: boolean;
}

const MIME = { webp: "image/webp", jpeg: "image/jpeg", png: "image/png" } as const;

function detectAlpha(source: CanvasImageSource, w: number, h: number): boolean {
  const s = Math.min(1, 256 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  const c = createCanvas(cw, ch);
  const ctx = get2d(c, true);
  ctx.drawImage(source, 0, 0, cw, ch);
  const d = ctx.getImageData(0, 0, cw, ch).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

async function encode(
  source: CanvasImageSource,
  w: number,
  h: number,
  mime: string,
  quality: number,
  flatten: boolean,
): Promise<Blob> {
  const c = createCanvas(w, h);
  const ctx = get2d(c);
  if (flatten) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);
  return canvasToBlob(c, mime, quality);
}

export async function compressImage(file: Blob, opts: CompressOptions): Promise<CompressResult> {
  const decoded = await decodeImage(file);
  try {
    let w = decoded.width;
    let h = decoded.height;
    if (opts.maxEdge && Math.max(w, h) > opts.maxEdge) {
      const s = opts.maxEdge / Math.max(w, h);
      w = Math.round(w * s);
      h = Math.round(h * s);
    }
    const hasAlpha = detectAlpha(decoded.source, decoded.width, decoded.height);

    // choose format
    let fmt: "webp" | "jpeg" | "png";
    let warning: string | undefined;
    if (opts.format === "auto") fmt = hasAlpha ? "webp" : "jpeg";
    else fmt = opts.format;
    if (fmt === "jpeg" && hasAlpha) warning = "JPEG 不支援透明，透明背景已變成白色。";

    const flatten = fmt === "jpeg";
    const encodeAt = async (width: number, height: number, q: number) => {
      let blob = await encode(decoded.source, width, height, MIME[fmt], q, flatten);
      if (fmt === "webp" && blob.type !== MIME.webp) {
        // Browser (e.g. Safari) cannot encode WebP → fall back
        fmt = hasAlpha ? "png" : "jpeg";
        warning = hasAlpha
          ? "此瀏覽器不支援 WebP 編碼，已改用 PNG 以保留透明。"
          : "此瀏覽器不支援 WebP 編碼，已改用 JPEG。";
        blob = await encode(decoded.source, width, height, MIME[fmt], q, fmt === "jpeg");
      }
      return blob;
    };

    let q = opts.quality;
    let blob = await encodeAt(w, h, q);
    let reached = true;

    if (opts.targetBytes) {
      const target = opts.targetBytes;
      reached = false;
      let curW = w;
      let curH = h;
      for (let round = 0; round < 8; round++) {
        if (fmt !== "png") {
          // binary search quality
          let lo = 0.05;
          let hi = Math.min(0.98, opts.quality > 0.05 ? Math.max(opts.quality, 0.5) : 0.98);
          let best: Blob | null = null;
          let bestQ = lo;
          for (let i = 0; i < 7; i++) {
            const mid = (lo + hi) / 2;
            const b = await encodeAt(curW, curH, mid);
            if (b.size <= target) {
              best = b;
              bestQ = mid;
              lo = mid;
            } else hi = mid;
          }
          if (best) {
            blob = best;
            q = bestQ;
            reached = true;
            break;
          }
          blob = await encodeAt(curW, curH, 0.05);
          q = 0.05;
        } else {
          blob = await encodeAt(curW, curH, 1);
          if (blob.size <= target) {
            reached = true;
            break;
          }
        }
        // still too large: shrink dimensions
        curW = Math.max(16, Math.round(curW * 0.85));
        curH = Math.max(16, Math.round(curH * 0.85));
      }
      w = curW;
      h = curH;
      if (!reached) warning = (warning ? warning + " " : "") + "無法壓縮至目標大小，已盡量縮小。";
      else if (w !== decoded.width && !opts.maxEdge) warning = (warning ? warning + " " : "") + "為達到目標大小，已縮小圖片尺寸。";
    }

    return { blob, width: w, height: h, mime: blob.type || MIME[fmt], quality: q, hasAlpha, warning, reachedTarget: reached };
  } finally {
    decoded.close();
  }
}

export function extForMime(mime: string): string {
  if (mime.includes("webp")) return "webp";
  if (mime.includes("png")) return "png";
  return "jpg";
}
