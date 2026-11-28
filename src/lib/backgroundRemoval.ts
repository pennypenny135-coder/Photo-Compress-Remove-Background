/**
 * Main-thread API for in-browser background removal.
 * - Talks to the Web Worker (model inference only).
 * - Applies the returned mask to the full-resolution image with OffscreenCanvas.
 * No network request ever carries image data.
 */
import { BgRemovalError, classifyError } from "./errors";
import {
  canvasToBlob,
  hasOffscreenCanvas,
} from "./imageCanvas";
import {
  refineAlpha,
  renderCutout,
  resizeMask,
  resolveBackground,
  type BackgroundOption,
  type RefineParams,
} from "./mask";
import { ACCEPTED_EXT, ACCEPTED_TYPES, MAX_INFERENCE_EDGE, type ModelId } from "./models";
import type { WorkerPhase, WorkerRequest, WorkerResponse } from "./workerProtocol";

// --------------------------------------------------------------------------------------------
// File validation & decoding
// --------------------------------------------------------------------------------------------
export function validateFile(file: File): void {
  const name = file.name.toLowerCase();
  const typeOk = (ACCEPTED_TYPES as readonly string[]).includes(file.type);
  const extOk = ACCEPTED_EXT.some((e) => name.endsWith(e));
  // Some browsers give an empty MIME type; accept by extension then. Reject explicit non-image types.
  if (!(typeOk || (file.type === "" && extOk))) throw new BgRemovalError("unsupported-format");
  if (file.size === 0) throw new BgRemovalError("corrupt-image", "empty file");
}

export type DecodedSource = { source: CanvasImageSource; width: number; height: number; close: () => void };

/** Decode a file (JPEG/PNG/WebP) into RGBA-capable image source. */
export async function decodeImage(file: Blob): Promise<DecodedSource> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch (e) {
      throw new BgRemovalError("corrupt-image", String(e));
    }
  }
  // Very old browsers: <img> fallback
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } catch (e) {
    throw new BgRemovalError("corrupt-image", String(e));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Max canvas area. iOS Safari caps canvas at ~16.7 MP. */
export function maxOutputPixels(): number {
  return isIOS() ? 16_000_000 : 80_000_000;
}

export function outputSize(W: number, H: number): { width: number; height: number; downscaled: boolean } {
  const max = maxOutputPixels();
  if (W * H <= max) return { width: W, height: H, downscaled: false };
  const s = Math.sqrt(max / (W * H));
  return { width: Math.floor(W * s), height: Math.floor(H * s), downscaled: true };
}

export function supportsInWorkerInference(): boolean {
  return typeof Worker !== "undefined" && hasOffscreenCanvas() && typeof createImageBitmap === "function";
}

// --------------------------------------------------------------------------------------------
// Worker client
// --------------------------------------------------------------------------------------------
export interface SegmentResult {
  mask: Uint8Array;
  width: number;
  height: number;
  provider: string;
  note?: string;
  elapsedMs: number;
}

export type StatusCallback = (phase: WorkerPhase, progress: number, message: string) => void;

interface Pending {
  id: string;
  onStatus?: StatusCallback;
  resolve: (r: SegmentResult | { provider: string }) => void;
  reject: (e: unknown) => void;
}

export class BackgroundRemovalClient {
  private worker: Worker | null = null;
  private pending: Pending | null = null;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (!supportsInWorkerInference()) throw new BgRemovalError("safari-compat");
    let w: Worker;
    try {
      w = new Worker(new URL("../workers/backgroundRemovalWorker.ts", import.meta.url), { type: "module" });
    } catch (e) {
      throw new BgRemovalError("safari-compat", String(e));
    }
    w.onmessage = (e: MessageEvent<WorkerResponse>) => this.handle(e.data);
    w.onerror = (e) => {
      const p = this.pending;
      this.pending = null;
      this.disposeWorker();
      p?.reject(new BgRemovalError("model-load", e.message || "worker error"));
    };
    w.onmessageerror = () => {
      const p = this.pending;
      this.pending = null;
      p?.reject(new BgRemovalError("unknown", "worker message error"));
    };
    this.worker = w;
    return w;
  }

  private handle(msg: WorkerResponse) {
    const p = this.pending;
    if (!p || p.id !== msg.id) return;
    switch (msg.type) {
      case "status":
        p.onStatus?.(msg.phase, msg.progress, msg.message);
        break;
      case "result":
        this.pending = null;
        p.resolve({
          mask: new Uint8Array(msg.mask),
          width: msg.width,
          height: msg.height,
          provider: msg.provider,
          note: msg.note,
          elapsedMs: msg.elapsedMs,
        });
        break;
      case "preloaded":
        this.pending = null;
        p.resolve({ provider: msg.provider });
        break;
      case "error":
        this.pending = null;
        p.reject(new BgRemovalError(msg.code, msg.detail));
        break;
    }
  }

  private send(req: WorkerRequest, onStatus?: StatusCallback): Promise<SegmentResult | { provider: string }> {
    if (this.pending) return Promise.reject(new BgRemovalError("unknown", "worker busy"));
    const worker = this.ensureWorker();
    return new Promise((resolve, reject) => {
      this.pending = { id: req.id, onStatus, resolve, reject };
      try {
        worker.postMessage(req);
      } catch (e) {
        this.pending = null;
        reject(new BgRemovalError(classifyError(e), String(e)));
      }
    });
  }

  async run(id: string, file: Blob, model: ModelId, onStatus?: StatusCallback): Promise<SegmentResult> {
    return (await this.send({ type: "run", id, model, file, maxEdge: MAX_INFERENCE_EDGE }, onStatus)) as SegmentResult;
  }

  async preload(id: string, model: ModelId, onStatus?: StatusCallback): Promise<string> {
    const r = await this.send({ type: "preload", id, model }, onStatus);
    return r.provider;
  }

  get busy(): boolean {
    return this.pending !== null;
  }

  /** Cancel by terminating the worker (the only reliable way to stop WASM/WebGPU inference). */
  cancel(): void {
    const p = this.pending;
    this.pending = null;
    this.disposeWorker();
    p?.reject(new BgRemovalError("cancelled"));
  }

  private disposeWorker() {
    this.worker?.terminate();
    this.worker = null;
  }

  dispose(): void {
    this.cancel();
  }
}

// --------------------------------------------------------------------------------------------
// Mask application / export
// --------------------------------------------------------------------------------------------
export const PREVIEW_EDGE = 1400;

export function previewSize(W: number, H: number): { width: number; height: number } {
  const s = Math.min(1, PREVIEW_EDGE / Math.max(W, H));
  return { width: Math.max(1, Math.round(W * s)), height: Math.max(1, Math.round(H * s)) };
}

/** Resize the raw model mask to (w × h). Cache the result when only refine params change. */
export function maskToSize(mask: { data: Uint8Array; width: number; height: number }, w: number, h: number): Uint8Array {
  try {
    return resizeMask(mask.data, mask.width, mask.height, w, h);
  } catch (e) {
    throw new BgRemovalError(classifyError(e) === "out-of-memory" ? "out-of-memory" : "too-large", String(e));
  }
}

export interface RenderOptions {
  source: CanvasImageSource;
  /** alpha already resized to width × height */
  alpha: Uint8Array;
  width: number;
  height: number;
  /** full-res width, to scale px params when rendering a preview */
  fullWidth: number;
  params: RefineParams;
  background: BackgroundOption;
  format: "png" | "jpeg";
  quality?: number;
}

export async function renderToBlob(o: RenderOptions): Promise<Blob> {
  try {
    const refined = refineAlpha(o.alpha, o.width, o.height, o.params, o.width / o.fullWidth);
    const bg = resolveBackground(o.background, o.format === "jpeg");
    const canvas = renderCutout(o.source, refined, o.width, o.height, bg);
    return await canvasToBlob(canvas, o.format === "jpeg" ? "image/jpeg" : "image/png", o.quality ?? 0.95);
  } catch (e) {
    if (e instanceof BgRemovalError) throw e;
    const code = classifyError(e);
    throw new BgRemovalError(code === "unknown" ? "too-large" : code, String(e));
  }
}
