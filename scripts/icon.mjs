// Draws the app icon (four tiles, one in the accent color) and writes PNG and ICO files.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT = path.join(import.meta.dirname, '..', 'assets');

const inRect = (px, py, x, y, w, h, r) => {
  const dx = Math.max(x + r - px, px - (x + w - r), 0);
  const dy = Math.max(y + r - py, py - (y + h - r), 0);
  return px >= x && px <= x + w && py >= y && py <= y + h && dx * dx + dy * dy <= r * r;
};

// Units are fractions of the icon. Last match wins.
const APP = [
  [0.03, 0.03, 0.94, 0.94, 0.22, [27, 28, 32]],
  [0.22, 0.22, 0.25, 0.25, 0.07, [236, 237, 240]],
  [0.53, 0.22, 0.25, 0.25, 0.07, [236, 237, 240]],
  [0.22, 0.53, 0.25, 0.25, 0.07, [236, 237, 240]],
  [0.53, 0.53, 0.25, 0.25, 0.07, [255, 122, 92]],
];
const TRAY = [
  [0.04, 0.04, 0.42, 0.42, 0.1, [176, 180, 188]],
  [0.54, 0.04, 0.42, 0.42, 0.1, [176, 180, 188]],
  [0.04, 0.54, 0.42, 0.42, 0.1, [176, 180, 188]],
  [0.54, 0.54, 0.42, 0.42, 0.1, [255, 122, 92]],
];

function draw(size, shapes) {
  const S = 6, px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, hits = 0;
      for (let i = 0; i < S * S; i++) {
        const u = (x + ((i % S) + 0.5) / S) / size, v = (y + (Math.floor(i / S) + 0.5) / S) / size;
        const s = shapes.findLast(([sx, sy, w, h, rad]) => inRect(u, v, sx, sy, w, h, rad));
        if (s) { r += s[5][0]; g += s[5][1]; b += s[5][2]; hits++; }
      }
      if (hits) px.set([r / hits, g / hits, b / hits, (255 * hits) / (S * S)].map(Math.round), (y * size + x) * 4);
    }
  }
  return px;
}

function png(size, px) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: size }, (_, y) => Buffer.concat([Buffer.from([0]), px.subarray(y * size * 4, (y + 1) * size * 4)])));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(([size, data], i) => {
    const o = 6 + i * 16;
    head[o] = head[o + 1] = size === 256 ? 0 : size;
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(([, d]) => d)]);
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'icon.png'), png(256, draw(256, APP)));
fs.writeFileSync(path.join(OUT, 'icon.ico'), ico([16, 24, 32, 48, 64, 256].map((s) => [s, png(s, draw(s, APP))])));
fs.writeFileSync(path.join(OUT, 'tray.png'), png(16, draw(16, TRAY)));
for (const [scale, size] of [['1.5', 24], ['2', 32]]) fs.writeFileSync(path.join(OUT, `tray@${scale}x.png`), png(size, draw(size, TRAY)));
