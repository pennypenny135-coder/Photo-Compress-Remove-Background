// Copies ONNX Runtime WASM assets into public/ so models run fully offline (no CDN).
// Usage: node scripts/copy-ort-assets.mjs
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const jobs = [
  {
    from: join(root, "node_modules/onnxruntime-web/dist"),
    to: join(root, "public/ort"),
    files: ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"],
  },
  {
    from: join(root, "node_modules/@huggingface/transformers/node_modules/onnxruntime-web/dist"),
    to: join(root, "public/ort-hf"),
    files: [
      "ort-wasm-simd-threaded.asyncify.wasm",
      "ort-wasm-simd-threaded.asyncify.mjs",
      "ort-wasm-simd-threaded.wasm",
      "ort-wasm-simd-threaded.mjs",
    ],
  },
];

for (const job of jobs) {
  mkdirSync(job.to, { recursive: true });
  for (const f of job.files) {
    const src = join(job.from, f);
    if (!existsSync(src)) {
      console.warn("skip (not found):", src);
      continue;
    }
    copyFileSync(src, join(job.to, f));
    console.log("copied", f, "->", job.to);
  }
}
