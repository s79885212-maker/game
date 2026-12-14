// Минимальный кодировщик PNG без зависимостей (только Node: zlib).
// Нужен для карты высот 16-bit — такой формат читают Unity, Godot и редакторы рельефа.

import { deflateSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

export type PngKind = 'gray8' | 'gray16' | 'rgb8' | 'rgba8';

/**
 * Кодирует картинку. data: gray8 — Uint8Array (w*h), gray16 — Uint16Array (w*h), rgb8 — Uint8Array (w*h*3),
 * rgba8 — Uint8Array (w*h*4, прозрачность не умножена на цвет).
 */
export function encodePng(width: number, height: number, kind: PngKind, data: Uint8Array | Uint16Array): Buffer {
  const channels = kind === 'rgba8' ? 4 : kind === 'rgb8' ? 3 : 1;
  const bytesPerSample = kind === 'gray16' ? 2 : 1;
  const rowBytes = width * channels * bytesPerSample;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (rowBytes + 1);
    raw[row] = 0; // фильтр строки: нет
    for (let x = 0; x < width * channels; x++) {
      const v = data[y * width * channels + x];
      if (bytesPerSample === 2) raw.writeUInt16BE(v, row + 1 + x * 2);
      else raw[row + 1 + x] = v;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bytesPerSample * 8; // глубина цвета
  ihdr[9] = kind === 'rgba8' ? 6 : kind === 'rgb8' ? 2 : 0; // тип: RGBA, RGB или оттенки серого
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
