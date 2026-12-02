// Draws the app icons as PNGs (no image tools needed): the board's brand mark,
// two kid-coloured squares, on the accent blue. "maskable" keeps the mark inside
// the 80 % safe zone Android crops launcher icons to.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function png(size, { maskable, badge = false }) {
  // A notification badge is drawn as a white mask on transparent, as Android expects.
  const bg = badge ? null : hex("#1F4FD8");
  const sq = badge ? [hex("#FFFFFF"), hex("#FFFFFF")] : [hex("#F6E1E8"), hex("#DFF1E3")];
  const radius = maskable ? 0 : size * 0.22; // launcher-style rounded square unless maskable
  const scale = badge ? 1.6 : maskable ? 0.9 : 1.12; // mark size relative to the canvas
  const mark = size * scale * 0.5;
  const gap = mark * 0.16;
  const s = (mark - gap) / 2; // each square
  const top = (size - s) / 2;
  const left = (size - (2 * s + gap)) / 2;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      let px = [0, 0, 0, 0];
      const cx = Math.min(x, size - 1 - x);
      const cy = Math.min(y, size - 1 - y);
      const outside = radius && cx < radius && cy < radius && Math.hypot(radius - cx, radius - cy) > radius;
      if (!outside && bg) px = [...bg, 255];
      for (let i = 0; i < 2; i++) {
        const x0 = left + i * (s + gap);
        if (x >= x0 && x < x0 + s && y >= top && y < top + s) px = [...sq[i], 255];
      }
      row.set(px, 1 + x * 4);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function writeIcons(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const size of [96, 192, 512]) fs.writeFileSync(path.join(dir, `icon-${size}.png`), png(size, { maskable: false }));
  fs.writeFileSync(path.join(dir, "maskable-512.png"), png(512, { maskable: true }));
  fs.writeFileSync(path.join(dir, "badge-96.png"), png(96, { maskable: false, badge: true }));
}
