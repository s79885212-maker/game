// Чтение и запись готовых .glb (glTF 2.0): нужно моделям, которые пришли со стороны (призванные существа).
// Свои модели пишет tools/models/export.ts. Здесь — только разбор: JSON, двоичный кусок и доступ к accessor.

export interface Accessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
  normalized?: boolean;
}
interface BufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
}
export interface Primitive {
  attributes: Record<string, number>;
  indices: number;
  material: number;
}
/** Нужные нам поля glTF; остальное проходит насквозь как есть. */
export interface Gltf {
  accessors: Accessor[];
  bufferViews: BufferView[];
  buffers: { byteLength: number }[];
  meshes: { name: string; primitives: Primitive[] }[];
  nodes: { name?: string; mesh?: number; skin?: number; children?: number[]; translation?: number[] }[];
  materials: any[];
  images?: { name: string; mimeType?: string; bufferView?: number }[];
  textures?: { source: number; sampler?: number }[];
  samplers?: unknown[];
  skins?: { joints: number[]; inverseBindMatrices?: number }[];
  animations?: { name: string; samplers: { input: number; output: number; interpolation?: string }[]; channels: { sampler: number; target: { node: number; path: string } }[] }[];
  [key: string]: unknown;
}
export interface Glb {
  json: Gltf;
  bin: Uint8Array;
}

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

export function readGlb(file: Uint8Array): Glb {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('это не .glb');
  let json: Gltf | undefined;
  let bin = new Uint8Array(0);
  for (let at = 12; at < file.byteLength; ) {
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === BIN_CHUNK) bin = body;
    at += 8 + length;
  }
  if (!json) throw new Error('в .glb нет описания');
  return { json, bin };
}

const pad = (n: number) => (n + 3) & ~3;

export function writeGlb({ json, bin }: Glb): Uint8Array {
  json.buffers = [{ byteLength: bin.byteLength }];
  const text = new TextEncoder().encode(JSON.stringify(json));
  const size = 12 + 8 + pad(text.length) + 8 + pad(bin.length);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, size, true);
  view.setUint32(12, pad(text.length), true);
  view.setUint32(16, JSON_CHUNK, true);
  out.fill(0x20, 20, 20 + pad(text.length)); // JSON добивается пробелами
  out.set(text, 20);
  const at = 20 + pad(text.length);
  view.setUint32(at, pad(bin.length), true);
  view.setUint32(at + 4, BIN_CHUNK, true);
  out.set(bin, at + 8);
  return out;
}

/** Байт в одном элементе accessor (вершина, индекс). */
export const elementBytes = (a: Accessor) => WIDTH[a.type] * BYTES[a.componentType];

/** Байты accessor плотно, без шага — чтобы копировать вершины целиком, какого бы типа они ни были. */
export function rawOf(g: Glb, index: number): Uint8Array {
  const a = g.json.accessors[index];
  const bv = g.json.bufferViews[a.bufferView];
  const size = elementBytes(a);
  const stride = bv.byteStride ?? size;
  const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Uint8Array(size * a.count);
  for (let i = 0; i < a.count; i++) out.set(g.bin.subarray(start + i * stride, start + i * stride + size), i * size);
  return out;
}

/** Числа accessor по порядку: float, индексы, номера костей. */
export function numbersOf(g: Glb, index: number): Float32Array | Uint32Array | Uint16Array | Uint8Array {
  const raw = rawOf(g, index);
  switch (g.json.accessors[index].componentType) {
    case 5126: return new Float32Array(raw.buffer);
    case 5125: return new Uint32Array(raw.buffer);
    case 5123: return new Uint16Array(raw.buffer);
    case 5121: return raw;
    default: throw new Error(`тип чисел ${g.json.accessors[index].componentType} не поддержан`);
  }
}

/** Сборщик нового двоичного куска: каждый accessor получает свой bufferView. */
export class BinWriter {
  private parts: Uint8Array[] = [];
  private length = 0;
  views: BufferView[] = [];
  accessors: Accessor[] = [];

  add(data: Uint8Array, a: Omit<Accessor, 'bufferView' | 'byteOffset'>, target?: number): number {
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: data.byteLength, ...(target ? { target } : {}) });
    this.parts.push(data);
    this.length += pad(data.byteLength);
    this.accessors.push({ ...a, bufferView: this.views.length - 1 });
    return this.accessors.length - 1;
  }

  bin(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += pad(p.byteLength);
    }
    return out;
  }
}
