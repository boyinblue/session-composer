// 앱 아이콘(build/icon.png, 256x256)을 만든다
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const N = 256, px = Buffer.alloc(N * N * 4);
const box = (x, y, w, h, r, [R, G, B]) => {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
    const dx = Math.max(x + r - i - .5, i + .5 - (x + w - r), 0), dy = Math.max(y + r - j - .5, j + .5 - (y + h - r), 0);
    const a = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + .5)); if (!a) continue;
    const o = (j * N + i) * 4, old = px[o + 3] / 255;
    [R, G, B].forEach((c, k) => { px[o + k] = old ? px[o + k] * (1 - a) + c * a : c; }); px[o + 3] = Math.max(px[o + 3], a * 255);
  }
};
box(8, 8, 240, 240, 48, [32, 35, 43]);
box(40, 56, 92, 30, 10, [91, 157, 255]); box(116, 100, 64, 30, 10, [255, 138, 91]);
box(64, 144, 100, 30, 10, [79, 201, 138]); box(152, 188, 64, 30, 10, [229, 185, 60]); box(176, 56, 40, 30, 10, [224, 108, 192]);
const raw = Buffer.concat(Array.from({ length: N }, (_, y) => Buffer.concat([Buffer.from([0]), px.subarray(y * N * 4, (y + 1) * N * 4)])));
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc32(b), b.length + 4); return o; };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(new URL('./icon.png', import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
