/**
 * Background removal Web Worker.
 *
 * - fast    : U2Netp via @bunnio/rembg-web (onnxruntime-web, WASM/CPU). Model: /models/u2netp.onnx (Cache Storage).
 * - quality : RMBG-1.4 via @huggingface/transformers `background-removal` pipeline (WebGPU → WASM fallback).
 *
 * The worker only returns an 8-bit alpha mask. Applying the mask to the full-resolution image
 * happens on the main thread, so output resolution is never reduced.
 * Everything runs locally – no image data ever leaves the browser.
 */
import { BgRemovalError, classifyError } from "@/lib/errors";
import { fetchModelWithCache, RMBG_REPO, U2NETP_URL } from "@/lib/modelLoader";
import type { ModelId } from "@/lib/models";
import type { WorkerPhase, WorkerRequest, WorkerResponse } from "@/lib/workerProtocol";

interface WorkerScope {
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  location: Location;
}
const ctx = self as unknown as WorkerScope;
const origin = ctx.location.origin;

type StatusFn = (phase: WorkerPhase, progress: number, message: string) => void;

// ---------------------------------------------------------------------------------------------
// Image decode / resize
// ---------------------------------------------------------------------------------------------
interface Decoded {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

async function decodeForInference(file: Blob, maxEdge: number): Promise<Decoded> {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
    throw new BgRemovalError("safari-compat");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (e) {
    throw new BgRemovalError("corrupt-image", String(e));
  }
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const c2d = canvas.getContext("2d", { willReadFrequently: true });
    if (!c2d) throw new BgRemovalError("out-of-memory");
    // Flatten transparency onto white so the model sees a sensible background.
    c2d.fillStyle = "#ffffff";
    c2d.fillRect(0, 0, width, height);
    c2d.imageSmoothingEnabled = true;
    c2d.imageSmoothingQuality = "high";
    c2d.drawImage(bitmap, 0, 0, width, height);
    const data = c2d.getImageData(0, 0, width, height);
    return { rgba: data.data, width, height };
  } finally {
    bitmap.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Fast mode – U2Netp
// ---------------------------------------------------------------------------------------------
interface U2Session {
  initialize(): Promise<void>;
  segment(img: Decoded): Promise<{ mask: Uint8Array; width: number; height: number }>;
}
let u2session: U2Session | null = null;

async function getU2Netp(status: StatusFn): Promise<U2Session> {
  if (u2session) return u2session;
  status("loading-model", 2, "載入模型中…");

  const [rembg, ort] = await Promise.all([import("@bunnio/rembg-web"), import("onnxruntime-web")]);
  // Serve the WASM runtime from our own origin (offline-capable, no CDN).
  ort.env.wasm.wasmPaths = `${origin}/ort/`;
  ort.env.wasm.proxy = false;

  const Base = rembg.rawSessions.U2NetpSession;

  class LocalU2Netp extends Base {
    constructor() {
      // WebGPU is not used for U2Netp: use the faster-compatible WASM/CPU provider.
      super({ executionProviders: ["wasm"], proxy: false, numThreads: 4 });
    }

    // Replace rembg-web's IndexedDB cache with Cache Storage.
    protected async downloadModel(): Promise<ArrayBuffer> {
      return fetchModelWithCache(U2NETP_URL, {
        minBytes: 4 * 1024 * 1024,
        maxBytes: 6 * 1024 * 1024,
        onProgress: (loaded, total, fromCache) => {
          const pct = total > 0 ? Math.min(100, (loaded / total) * 100) : 0;
          status(
            "loading-model",
            2 + pct * 0.6,
            fromCache ? "從快取載入模型…" : `下載模型 ${Math.round(pct)}%`,
          );
        },
      });
    }

    async segment(img: Decoded) {
      const size = 320;
      // 1. Resize to 320×320
      const src = new OffscreenCanvas(img.width, img.height);
      const sctx = src.getContext("2d")!;
      sctx.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
      const small = new OffscreenCanvas(size, size);
      const mctx = small.getContext("2d", { willReadFrequently: true })!;
      mctx.imageSmoothingEnabled = true;
      mctx.imageSmoothingQuality = "high";
      mctx.drawImage(src, 0, 0, size, size);
      const px = mctx.getImageData(0, 0, size, size).data;

      // 2. Normalise (same as rembg: divide by max, then ImageNet mean/std), CHW layout
      let maxV = 1e-6;
      for (let i = 0; i < px.length; i += 4) {
        maxV = Math.max(maxV, px[i] / 255, px[i + 1] / 255, px[i + 2] / 255);
      }
      const mean = [0.485, 0.456, 0.406];
      const std = [0.229, 0.224, 0.225];
      const plane = size * size;
      const input = new Float32Array(3 * plane);
      for (let i = 0; i < plane; i++) {
        for (let c = 0; c < 3; c++) {
          input[c * plane + i] = (px[i * 4 + c] / 255 / maxV - mean[c]) / std[c];
        }
      }

      // 3. Inference
      const tensor = new ort.Tensor("float32", input, [1, 3, size, size]);
      const inputName = this.getInputName();
      const outputs = await this.runInference({ [inputName]: tensor });
      const first = outputs[Object.keys(outputs)[0]];
      const raw = first.data as Float32Array;

      // 4. Min–max normalise → 8-bit mask
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < plane; i++) {
        if (raw[i] < min) min = raw[i];
        if (raw[i] > max) max = raw[i];
      }
      const range = Math.max(max - min, 1e-6);
      const mask = new Uint8Array(plane);
      for (let i = 0; i < plane; i++) mask[i] = Math.round(((raw[i] - min) / range) * 255);
      tensor.dispose?.();
      return { mask, width: size, height: size };
    }
  }

  const session = new LocalU2Netp() as unknown as U2Session;
  try {
    await session.initialize();
  } catch (e) {
    if (e instanceof BgRemovalError) throw e;
    const code = classifyError(e);
    throw new BgRemovalError(code === "model-download" ? "model-download" : code === "out-of-memory" ? "out-of-memory" : "model-load", String(e));
  }
  u2session = session;
  return session;
}

// ---------------------------------------------------------------------------------------------
// Quality mode – RMBG-1.4 via Transformers.js
// ---------------------------------------------------------------------------------------------
type RmbgPipe = (input: unknown) => Promise<{ data: Uint8ClampedArray | Uint8Array; width: number; height: number; channels: number }>;
let rmbgPipe: RmbgPipe | null = null;
let rmbgDevice: "webgpu" | "wasm" = "wasm";
let rmbgNote: string | undefined;

async function detectWebGPU(): Promise<{ ok: boolean; f16: boolean }> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
    if (!gpu) return { ok: false, f16: false };
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { ok: false, f16: false };
    return { ok: true, f16: adapter.features.has("shader-f16") };
  } catch {
    return { ok: false, f16: false };
  }
}

async function buildRmbg(device: "webgpu" | "wasm", f16: boolean, status: StatusFn): Promise<RmbgPipe> {
  const tf = await import("@huggingface/transformers");
  const env = tf.env;
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.useBrowserCache = true; // Cache Storage ("transformers-cache")

  const ua = navigator.userAgent;
  const isSafari = /safari/i.test(ua) && !/chrome|chromium|android/i.test(ua);
  const suffix = device === "wasm" && isSafari ? "" : ".asyncify";
  const onnxEnv = env.backends.onnx as unknown as { wasm: { wasmPaths: unknown; proxy: boolean } };
  onnxEnv.wasm.wasmPaths = {
    mjs: `${origin}/ort-hf/ort-wasm-simd-threaded${suffix}.mjs`,
    wasm: `${origin}/ort-hf/ort-wasm-simd-threaded${suffix}.wasm`,
  };
  onnxEnv.wasm.proxy = false;

  const dtype = device === "webgpu" ? (f16 ? "fp16" : "fp32") : "q8";
  const files = new Map<string, { loaded: number; total: number }>();

  const pipe = await (tf.pipeline as unknown as (task: string, model: string, opts: Record<string, unknown>) => Promise<RmbgPipe>)(
    "background-removal",
    RMBG_REPO,
    {
      device,
      dtype,
      // RMBG-1.4's config.json declares model_type "SegformerForSemanticSegmentation" (a class name),
      // which the pipeline cannot map. Override it so the official `background-removal` pipeline can load it.
      config: { model_type: "segformer", architectures: ["SegformerForSemanticSegmentation"] },
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status === "progress" && p.file && p.total) {
          files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
          let l = 0;
          let t = 0;
          files.forEach((v) => {
            l += v.loaded;
            t += v.total;
          });
          const pct = t ? (l / t) * 100 : 0;
          status(
            "loading-model",
            2 + pct * 0.6,
            `下載高品質模型 ${Math.round(pct)}%（${(l / 1048576).toFixed(1)} / ${(t / 1048576).toFixed(1)} MB）`,
          );
        } else if (p.status === "ready") {
          status("loading-model", 64, "模型已就緒");
        }
      },
    },
  );
  return pipe;
}

async function getRmbg(status: StatusFn): Promise<RmbgPipe> {
  if (rmbgPipe) return rmbgPipe;
  status("loading-model", 2, "載入高品質模型中（首次載入較慢）…");

  const gpu = await detectWebGPU();
  let webgpuError: unknown = null;
  if (gpu.ok) {
    try {
      rmbgPipe = await buildRmbg("webgpu", gpu.f16, status);
      rmbgDevice = "webgpu";
      rmbgNote = undefined;
      return rmbgPipe;
    } catch (e) {
      webgpuError = e;
      if (classifyError(e) === "model-download") throw new BgRemovalError("model-download", String(e));
      status("loading-model", 5, "WebGPU 初始化失敗，改用 WASM…");
    }
  }
  try {
    rmbgPipe = await buildRmbg("wasm", false, status);
    rmbgDevice = "wasm";
    rmbgNote = gpu.ok ? "WebGPU 初始化失敗，已改用 WASM" : "此裝置不支援 WebGPU，使用 WASM（較慢）";
    return rmbgPipe;
  } catch (e) {
    const code = classifyError(e);
    if (code === "model-download") throw new BgRemovalError("model-download", String(e));
    if (code === "out-of-memory") throw new BgRemovalError("out-of-memory", String(e));
    throw new BgRemovalError(webgpuError ? "wasm-fallback" : "model-load", String(e));
  }
}

async function runRmbg(img: Decoded, status: StatusFn): Promise<{ mask: Uint8Array; width: number; height: number }> {
  const tf = await import("@huggingface/transformers");
  const rgb = new Uint8ClampedArray(img.width * img.height * 3);
  for (let i = 0, j = 0; i < img.rgba.length; i += 4, j += 3) {
    rgb[j] = img.rgba[i];
    rgb[j + 1] = img.rgba[i + 1];
    rgb[j + 2] = img.rgba[i + 2];
  }
  const input = new tf.RawImage(rgb, img.width, img.height, 3);

  let pipe = await getRmbg(status);
  status("processing", 70, "處理中…");
  let out;
  try {
    out = await pipe(input);
  } catch (e) {
    if (rmbgDevice === "webgpu" && classifyError(e) !== "out-of-memory") {
      // WebGPU failed at inference time → rebuild with WASM and retry once.
      rmbgPipe = null;
      status("loading-model", 5, "WebGPU 執行失敗，改用 WASM 重試…");
      try {
        rmbgPipe = await buildRmbg("wasm", false, status);
        rmbgDevice = "wasm";
        rmbgNote = "WebGPU 執行失敗，已改用 WASM";
        pipe = rmbgPipe;
        status("processing", 70, "處理中…");
        out = await pipe(input);
      } catch (e2) {
        throw new BgRemovalError(classifyError(e2) === "out-of-memory" ? "out-of-memory" : "wasm-fallback", String(e2));
      }
    } else {
      throw e;
    }
  }
  const { data, width, height, channels } = out;
  const mask = new Uint8Array(width * height);
  if (channels === 4) {
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3];
  } else {
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * channels];
  }
  return { mask, width, height };
}

// ---------------------------------------------------------------------------------------------
// Message handling
// ---------------------------------------------------------------------------------------------
function post(msg: WorkerResponse, transfer?: Transferable[]) {
  ctx.postMessage(msg, transfer);
}

async function ensureModel(model: ModelId, status: StatusFn): Promise<string> {
  if (model === "fast") {
    await getU2Netp(status);
    return "wasm";
  }
  await getRmbg(status);
  return rmbgDevice;
}

ctx.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  const status: StatusFn = (phase, progress, message) =>
    post({ type: "status", id: req.id, phase, progress: Math.min(100, Math.round(progress)), message });

  try {
    if (req.type === "preload") {
      const provider = await ensureModel(req.model, status);
      post({ type: "preloaded", id: req.id, provider });
      return;
    }

    const started = performance.now();
    status("loading-model", 1, "準備中…");
    const decoded = await decodeForInference(req.file, req.maxEdge);

    let result: { mask: Uint8Array; width: number; height: number };
    let provider: string;
    let note: string | undefined;
    if (req.model === "fast") {
      const session = await getU2Netp(status);
      status("processing", 70, "處理中…");
      result = await session.segment(decoded);
      provider = "wasm";
      note = "此模式使用較快相容設定（WASM／CPU）";
    } else {
      result = await runRmbg(decoded, status);
      provider = rmbgDevice;
      note = rmbgNote;
    }
    status("processing", 95, "整理遮罩…");
    post(
      {
        type: "result",
        id: req.id,
        mask: result.mask.buffer as ArrayBuffer,
        width: result.width,
        height: result.height,
        provider,
        note,
        elapsedMs: performance.now() - started,
      },
      [result.mask.buffer as ArrayBuffer],
    );
  } catch (err) {
    const code = err instanceof BgRemovalError ? err.code : classifyError(err);
    post({
      type: "error",
      id: req.id,
      code: code === "unknown" && req.type === "run" ? "unknown" : code,
      detail: err instanceof Error ? (err as BgRemovalError).detail ?? err.message : String(err),
    });
  }
};
