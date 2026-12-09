// Genera los iconos PNG de la app (pelota de tenis sobre verde) sin dependencias.
// Uso: node icons/gen-icons.mjs
import zlib from 'node:zlib';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(tipo, datos) {
  const t = Buffer.from(tipo, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, datos])));
  return Buffer.concat([len, t, datos, crc]);
}
function png(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bits, RGBA
  const filas = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    filas[y * (w * 4 + 1)] = 0;
    rgba.copy(filas, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const idat = zlib.deflateSync(filas, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function dibujar(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2, cy = size / 2, R = size * 0.40;
  const seam = size * 0.30; // radio de las costuras
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    // fondo verde
    let r = 11, g = 125, b = 91, a = 255;
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
    if (d <= R) {
      // pelota amarillo-verdosa con sombreado
      const sombra = 1 - (d / R) * 0.25;
      r = Math.round(197 * sombra); g = Math.round(224 * sombra); b = Math.round(62 * sombra);
      // costuras: dos arcos blancos (curvas cercanas a |dx|≈seam)
      const c1 = Math.abs(Math.hypot(dx - R * 0.9, dy) - R * 1.05);
      const c2 = Math.abs(Math.hypot(dx + R * 0.9, dy) - R * 1.05);
      if (c1 < size * 0.028 || c2 < size * 0.028) { r = 250; g = 250; b = 250; }
    }
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
  }
  return png(size, size, buf);
}

for (const s of [192, 512]) {
  writeFileSync(path.join(AQUI, `icon-${s}.png`), dibujar(s));
  console.log(`icon-${s}.png`);
}
// SVG sencillo (para la pestaña)
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0b7d5b"/><circle cx="32" cy="32" r="18" fill="#c5e03e"/><path d="M18 18 A26 26 0 0 1 18 46" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M46 18 A26 26 0 0 0 46 46" fill="none" stroke="#fff" stroke-width="2.4"/></svg>`;
writeFileSync(path.join(AQUI, 'icon.svg'), svg);
console.log('icon.svg');
