/**
 * Model download + Cache Storage helpers.
 * Works both in the main thread and inside a Web Worker.
 * Nothing here ever uploads user data: it only GETs static model files.
 */
import { BgRemovalError } from "./errors";
import type { ModelId } from "./models";

export const MODEL_CACHE_NAME = "bg-removal-models-v1";
/** transformers.js default Cache Storage name (env.cacheKey). */
export const HF_CACHE_NAME = "transformers-cache";
export const U2NETP_URL = "/models/u2netp.onnx";
export const RMBG_REPO = "briaai/RMBG-1.4";

export type DownloadProgress = (loaded: number, total: number, fromCache: boolean) => void;

function hasCacheStorage(): boolean {
  return typeof caches !== "undefined";
}

/** Fetch a model file, preferring Cache Storage; stores it after download. */
export async function fetchModelWithCache(
  url: string,
  opts: { cacheName?: string; minBytes?: number; maxBytes?: number; onProgress?: DownloadProgress } = {},
): Promise<ArrayBuffer> {
  const cacheName = opts.cacheName ?? MODEL_CACHE_NAME;
  let cache: Cache | null = null;

  if (hasCacheStorage()) {
    try {
      cache = await caches.open(cacheName);
      const hit = await cache.match(url);
      if (hit) {
        const buf = await hit.arrayBuffer();
        if (validSize(buf.byteLength, opts)) {
          opts.onProgress?.(buf.byteLength, buf.byteLength, true);
          return buf;
        }
        await cache.delete(url); // corrupted cache entry
      }
    } catch {
      cache = null; // Cache Storage unavailable (private mode etc.) – continue without cache
    }
  }

  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new BgRemovalError("model-download", String(e));
  }
  if (!res.ok) throw new BgRemovalError("model-download", `HTTP ${res.status}`);

  const total = Number(res.headers.get("content-length") ?? 0);
  let buffer: ArrayBuffer;
  if (res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.length;
        opts.onProgress?.(loaded, total || loaded, false);
      }
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    buffer = merged.buffer;
  } else {
    buffer = await res.arrayBuffer();
  }

  if (!validSize(buffer.byteLength, opts)) {
    throw new BgRemovalError("model-download", `Unexpected model size: ${buffer.byteLength}`);
  }

  if (cache) {
    try {
      await cache.put(
        url,
        new Response(buffer.slice(0), {
          headers: { "content-type": "application/octet-stream", "content-length": String(buffer.byteLength) },
        }),
      );
    } catch {
      /* quota exceeded etc. – model still usable this session */
    }
  }
  return buffer;
}

function validSize(size: number, opts: { minBytes?: number; maxBytes?: number }): boolean {
  if (opts.minBytes && size < opts.minBytes) return false;
  if (opts.maxBytes && size > opts.maxBytes) return false;
  return size > 0;
}

/** Is the given model already stored locally (available offline)? */
export async function isModelCached(model: ModelId): Promise<boolean> {
  if (!hasCacheStorage()) return false;
  try {
    if (model === "fast") {
      const hit = await caches.match(U2NETP_URL, { cacheName: MODEL_CACHE_NAME });
      return !!hit;
    }
    const cache = await caches.open(HF_CACHE_NAME);
    const keys = await cache.keys();
    return keys.some((r) => r.url.includes(RMBG_REPO) && r.url.endsWith(".onnx"));
  } catch {
    return false;
  }
}

/** Remove all locally cached models (frees storage). */
export async function clearModelCaches(): Promise<void> {
  if (!hasCacheStorage()) return;
  await caches.delete(MODEL_CACHE_NAME);
  try {
    const cache = await caches.open(HF_CACHE_NAME);
    const keys = await cache.keys();
    await Promise.all(keys.filter((r) => r.url.includes(RMBG_REPO)).map((r) => cache.delete(r)));
  } catch {
    /* ignore */
  }
}
