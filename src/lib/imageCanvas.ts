/** Canvas helpers: OffscreenCanvas when available, HTMLCanvasElement as fallback (older Safari). */

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type Any2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export function hasOffscreenCanvas(): boolean {
  return typeof OffscreenCanvas !== "undefined";
}

export function createCanvas(width: number, height: number): AnyCanvas {
  if (hasOffscreenCanvas()) return new OffscreenCanvas(width, height);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

export function get2d(canvas: AnyCanvas, willReadFrequently = false): Any2D {
  const ctx = canvas.getContext("2d", { willReadFrequently }) as Any2D | null;
  if (!ctx) throw new Error("Canvas 2D context unavailable (possibly out of memory)");
  return ctx;
}

export async function canvasToBlob(canvas: AnyCanvas, type: string, quality?: number): Promise<Blob> {
  if ("convertToBlob" in canvas) {
    return canvas.convertToBlob({ type, quality });
  }
  return new Promise<Blob>((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob(
      (b) => (b ? resolve(b) : reject(new Error("toBlob returned null"))),
      type,
      quality,
    );
  });
}

/** Trigger a download using an object URL, then revoke it. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser time to start the download before revoking.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
