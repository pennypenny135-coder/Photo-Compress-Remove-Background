// Generates simple PWA icons (pure Node, no dependencies).
// Usage: node scripts/generate-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x / size, y / size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

// maskable: full-bleed background; any: rounded square
function icon(size, maskable) {
  return png(size, (u, v) => {
    // rounded-square mask
    if (!maskable) {
      const r = 0.22;
      const dx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0);
      const dy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0);
      if (Math.hypot(dx, dy) > r) return [0, 0, 0, 0];
    }
    let c = mix([79, 70, 229], [168, 85, 247], (u + v) / 2);
    const s = maskable ? 0.8 : 1; // safe zone scale
    const cu = (u - 0.5) / s + 0.5, cv = (v - 0.5) / s + 0.5;
    // checkerboard "transparent" photo frame
    const inFrame = cu > 0.24 && cu < 0.76 && cv > 0.28 && cv < 0.72;
    if (inFrame) {
      const cx = Math.floor((cu - 0.24) / 0.065), cy = Math.floor((cv - 0.28) / 0.065);
      c = (cx + cy) % 2 === 0 ? [255, 255, 255] : [226, 232, 240];
      // subject silhouette (circle + shoulders)
      const head = Math.hypot(cu - 0.5, cv - 0.44) < 0.075;
      const body = cv > 0.54 && Math.hypot((cu - 0.5) / 0.17, (cv - 0.72) / 0.16) < 1;
      if (head || body) c = [79, 70, 229];
    }
    return [...c, 255];
  });
}
mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-192.png", icon(192, false));
writeFileSync("public/icons/icon-512.png", icon(512, false));
writeFileSync("public/icons/maskable-512.png", icon(512, true));
writeFileSync("public/icons/apple-touch-icon.png", icon(180, true));
console.log("icons generated");
