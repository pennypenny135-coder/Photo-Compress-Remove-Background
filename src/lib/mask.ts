/**
 * Alpha mask utilities. All work happens locally on canvases / typed arrays.
 *
 *  raw model mask (small) --resizeMask--> full-size alpha --refineAlpha--> final alpha --renderCutout--> canvas
 *
 * `refineAlpha` + `renderCutout` can be re-run with new parameters without re-running the model.
 */
import { createCanvas, get2d, type AnyCanvas } from "./imageCanvas";

export interface RefineParams {
  /** 0–10 px edge feather (blur) */
  feather: number;
  /** 0–100 edge threshold (0 = keep soft mask) */
  threshold: number;
  /** −10…+10 px: negative shrinks the foreground, positive expands it */
  shift: number;
}

export type BackgroundKind = "transparent" | "white" | "black" | "custom";

export interface BackgroundOption {
  kind: BackgroundKind;
  /** hex colour, used when kind === "custom" */
  color: string;
}

export const DEFAULT_REFINE: Record<"fast" | "quality", RefineParams> = {
  fast: { feather: 1, threshold: 25, shift: 0 },
  quality: { feather: 0, threshold: 0, shift: 0 },
};

export function parseHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Resolve the RGB fill for an output background. `forceOpaque` is used for JPG (transparent → white). */
export function resolveBackground(bg: BackgroundOption, forceOpaque = false): [number, number, number] | null {
  switch (bg.kind) {
    case "white":
      return [255, 255, 255];
    case "black":
      return [0, 0, 0];
    case "custom":
      return parseHex(bg.color);
    default:
      return forceOpaque ? [255, 255, 255] : null;
  }
}

/** Upscale (or downscale) a raw 8-bit model mask to (W × H) with smooth interpolation. */
export function resizeMask(mask: Uint8Array, mw: number, mh: number, W: number, H: number): Uint8Array {
  if (mw === W && mh === H) return mask.slice();
  const small = createCanvas(mw, mh);
  const sctx = get2d(small);
  const img = sctx.createImageData(mw, mh);
  for (let i = 0; i < mask.length; i++) {
    const o = i * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = mask[i];
    img.data[o + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);

  const big = createCanvas(W, H);
  const bctx = get2d(big, true);
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = "high";
  bctx.drawImage(small as CanvasImageSource, 0, 0, W, H);
  const data = bctx.getImageData(0, 0, W, H).data;
  const out = new Uint8Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4];
  return out;
}

// --------------------------------------------------------------------------------------------
// Refinement
// --------------------------------------------------------------------------------------------

function boxBlurPass(src: Uint8Array, dst: Uint8Array, W: number, H: number, r: number, horizontal: boolean) {
  const div = 2 * r + 1;
  const half = div >> 1;
  const lines = horizontal ? H : W;
  const len = horizontal ? W : H;
  const step = horizontal ? 1 : W;
  const lineStep = horizontal ? W : 1;
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    let sum = src[base] * (r + 1);
    for (let i = 1; i <= r; i++) sum += src[base + Math.min(i, len - 1) * step];
    for (let x = 0; x < len; x++) {
      dst[base + x * step] = ((sum + half) / div) | 0;
      sum += src[base + Math.min(x + r + 1, len - 1) * step] - src[base + Math.max(x - r, 0) * step];
    }
  }
}

function boxBlur(src: Uint8Array, W: number, H: number, r: number): Uint8Array {
  if (r <= 0) return src.slice();
  const a = new Uint8Array(src.length);
  const b = new Uint8Array(src.length);
  boxBlurPass(src, a, W, H, r, true);
  boxBlurPass(a, b, W, H, r, false);
  // second iteration → smoother (triangle-like) falloff
  boxBlurPass(b, a, W, H, r, true);
  boxBlurPass(a, b, W, H, r, false);
  return b;
}

function blurFractional(src: Uint8Array, W: number, H: number, radius: number): Uint8Array {
  if (radius <= 0.05) return src;
  const r0 = Math.floor(radius);
  const f = radius - r0;
  const a = boxBlur(src, W, H, r0);
  if (f < 0.05) return a;
  const b = boxBlur(src, W, H, r0 + 1);
  for (let i = 0; i < a.length; i++) a[i] = Math.round(a[i] * (1 - f) + b[i] * f);
  return a;
}

function morphStep(src: Uint8Array, dst: Uint8Array, tmp: Uint8Array, W: number, H: number, dilate: boolean, square: boolean) {
  const pick = dilate ? Math.max : Math.min;
  if (square) {
    // horizontal 3
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const c = src[row + x];
        const l = src[row + (x > 0 ? x - 1 : x)];
        const r = src[row + (x < W - 1 ? x + 1 : x)];
        tmp[row + x] = pick(c, l, r);
      }
    }
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const up = (y > 0 ? y - 1 : y) * W;
      const dn = (y < H - 1 ? y + 1 : y) * W;
      for (let x = 0; x < W; x++) dst[row + x] = pick(tmp[row + x], tmp[up + x], tmp[dn + x]);
    }
  } else {
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const up = (y > 0 ? y - 1 : y) * W;
      const dn = (y < H - 1 ? y + 1 : y) * W;
      for (let x = 0; x < W; x++) {
        const l = x > 0 ? x - 1 : x;
        const r = x < W - 1 ? x + 1 : x;
        dst[row + x] = pick(src[row + x], src[row + l], src[row + r], src[up + x], src[dn + x]);
      }
    }
  }
}

/** Expand (dilate) / shrink (erode) using alternating cross & square 3×3 steps ≈ round structuring element. */
function morph(src: Uint8Array, W: number, H: number, amount: number): Uint8Array {
  const n = Math.round(Math.abs(amount));
  if (n === 0) return src;
  const dilate = amount > 0;
  let a = src.slice();
  let b = new Uint8Array(src.length);
  const tmp = new Uint8Array(src.length);
  for (let i = 0; i < n; i++) {
    morphStep(a, b, tmp, W, H, dilate, i % 2 === 1);
    [a, b] = [b, a];
  }
  return a;
}

/**
 * Apply threshold → expand/shrink → feather to an alpha channel.
 * `scale` converts pixel-based params when working on a downscaled preview (preview width / full width).
 */
export function refineAlpha(alpha: Uint8Array, W: number, H: number, params: RefineParams, scale = 1): Uint8Array {
  let a = alpha;

  if (params.threshold > 0) {
    const c = Math.min(250, params.threshold * 2.55);
    const lo = c - 16;
    const hi = c + 16;
    const out = new Uint8Array(a.length);
    const k = 255 / (hi - lo);
    for (let i = 0; i < a.length; i++) {
      const v = a[i];
      out[i] = v <= lo ? 0 : v >= hi ? 255 : Math.round((v - lo) * k);
    }
    a = out;
  }

  if (params.shift !== 0) a = morph(a, W, H, params.shift * scale);
  if (params.feather > 0) a = blurFractional(a, W, H, params.feather * scale);
  return a;
}

/** Composite the source image with the refined alpha (and optional solid background). */
export function renderCutout(
  source: CanvasImageSource,
  alpha: Uint8Array,
  W: number,
  H: number,
  bgRgb: [number, number, number] | null,
): AnyCanvas {
  const canvas = createCanvas(W, H);
  const ctx = get2d(canvas, true);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, W, H);
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  if (bgRgb) {
    const [br, bgc, bb] = bgRgb;
    for (let i = 0, p = 0; p < alpha.length; i += 4, p++) {
      const srcA = d[i + 3];
      const outA = srcA === 255 ? alpha[p] : (srcA * alpha[p]) / 255;
      const t = outA / 255;
      d[i] = br + (d[i] - br) * t;
      d[i + 1] = bgc + (d[i + 1] - bgc) * t;
      d[i + 2] = bb + (d[i + 2] - bb) * t;
      d[i + 3] = 255;
    }
  } else {
    for (let i = 0, p = 0; p < alpha.length; i += 4, p++) {
      const srcA = d[i + 3];
      d[i + 3] = srcA === 255 ? alpha[p] : Math.round((srcA * alpha[p]) / 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Stable key for caching renders. */
export function paramsKey(p: RefineParams, bg: BackgroundOption, format: string): string {
  return `${p.feather}|${p.threshold}|${p.shift}|${bg.kind}|${bg.kind === "custom" ? bg.color : ""}|${format}`;
}
