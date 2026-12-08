// Generates the PNG icons (no dependencies). Run: node tools/make-icons.js
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function crc32(buf) {
  let c, crc = ~0;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x / size, y / size);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ]);
}

// Notebook page: cream paper, blue rules, red margin line, bold "A" made of blocks.
function pixel(u, v) {
  const paper = [250, 243, 220], blue = [120, 160, 210], red = [214, 90, 90], ink = [40, 70, 130];
  // letter "A" built from rectangles and slanted bars
  const cx = 0.5, top = 0.2, bot = 0.8;
  if (v > top && v < bot) {
    const t = (v - top) / (bot - top);
    const half = 0.04 + t * 0.22;
    const barW = 0.075;
    const left = cx - half, right = cx + half;
    if (Math.abs(u - left) < barW / 2 + 0.01 || Math.abs(u - right) < barW / 2 + 0.01) return ink;
    if (t > 0.58 && t < 0.7 && u > left && u < right) return ink;
  }
  if (Math.abs(u - 0.14) < 0.006) return red;
  for (let i = 1; i <= 7; i++) if (Math.abs(v - i / 8) < 0.005) return blue;
  return paper;
}

const out = path.join(__dirname, '..', 'icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-512.png'), png(512, pixel));
fs.writeFileSync(path.join(out, 'icon-192.png'), png(192, pixel));
fs.writeFileSync(path.join(out, 'apple-touch-icon.png'), png(180, pixel));
console.log('icons written');
