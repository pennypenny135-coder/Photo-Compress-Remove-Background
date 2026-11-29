import type { NextConfig } from "next";

const longCache = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];

const nextConfig: NextConfig = {
  // @bunnio/rembg-web imports "onnxruntime-web". Use the smaller WASM-only build (CPU/WASM provider),
  // so we only need to ship ort-wasm-simd-threaded.{mjs,wasm} in /public/ort.
  turbopack: {
    resolveAlias: {
      "onnxruntime-web": "onnxruntime-web/wasm",
    },
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      { source: "/models/:path*", headers: longCache },
      { source: "/ort/:path*", headers: longCache },
      { source: "/ort-hf/:path*", headers: longCache },
    ];
  },
};

export default nextConfig;
