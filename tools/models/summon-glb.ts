// Готовит модель призванного существа к игре: из .glb художника — лёгкий .glb с уровнями подробности.
//
//   • Картинки вынимаются из файла: те же карты лежат рядом (textures/<имя>.png), там Unity их сжимает.
//     Внутри .glb движок держал бы каждую карту 2048² без сжатия (22 МБ). Имена карт остаются в материале — extras.maps.
//   • Дальние уровни (…_lod1, …_lod2) — упрощение склейкой вершин по ячейкам: скелет и клипы общие, поэтому
//     существо двигается одинаково на любом расстоянии.
//
// Сами вершины, веса, клипы и материалы ближнего уровня не меняются.

import { BinWriter, elementBytes, numbersOf, rawOf } from './glb.ts';
import type { Glb, Primitive } from './glb.ts';

/** Размер ячейки склейки по уровням — доля роста модели. */
export const LOD_CELLS = [0.016, 0.034];

const MAPS = { base: 'baseColorTexture', roughness: 'metallicRoughnessTexture' } as const;

/** Имена карт материала: base, normal, roughness, emission → имя картинки. */
function mapsOf(g: Glb, m: any): Record<string, string> {
  const nameOf = (t?: { index: number }) => (t ? g.json.images![g.json.textures![t.index].source].name : undefined);
  const maps: Record<string, string | undefined> = {
    base: nameOf(m.pbrMetallicRoughness?.[MAPS.base]),
    normal: nameOf(m.normalTexture),
    roughness: nameOf(m.pbrMetallicRoughness?.[MAPS.roughness]),
    emission: nameOf(m.emissiveTexture),
  };
  return Object.fromEntries(Object.entries(maps).filter(([, v]) => v)) as Record<string, string>;
}

interface Reduced {
  /** Из какой исходной вершины взять нормаль, uv, кости. */
  source: number[];
  /** Из какой вершины взять положение: у всей ячейки оно одно, поэтому щелей нет. */
  place: number[];
  triangles: number[];
}

/**
 * Склейка: вершины одной ячейки сходятся в одну точку, треугольники, которые схлопнулись, пропадают.
 * Разные кости, куски развёртки и стороны поверхности остаются разными вершинами в этой точке — цвет не «течёт».
 */
export function reduce(pos: ArrayLike<number>, normal: ArrayLike<number>, uv: ArrayLike<number> | null, bone: (v: number) => number, index: ArrayLike<number>, cell: number): Reduced {
  const n = pos.length / 3;
  const cellOf = new Array<string>(n);
  const sum = new Map<string, [number, number, number, number]>();
  for (let v = 0; v < n; v++) {
    const k = `${Math.floor(pos[v * 3] / cell)},${Math.floor(pos[v * 3 + 1] / cell)},${Math.floor(pos[v * 3 + 2] / cell)}`;
    cellOf[v] = k;
    const s = sum.get(k) ?? [0, 0, 0, 0];
    for (let a = 0; a < 3; a++) s[a] += pos[v * 3 + a];
    s[3]++;
    sum.set(k, s);
  }
  // Точка ячейки — настоящая вершина, ближайшая к среднему: силуэт не сдувается.
  const best = new Map<string, { v: number; d: number }>();
  for (let v = 0; v < n; v++) {
    const s = sum.get(cellOf[v])!;
    const d = [0, 1, 2].reduce((q, a) => q + (pos[v * 3 + a] - s[a] / s[3]) ** 2, 0);
    const b = best.get(cellOf[v]);
    if (!b || d < b.d) best.set(cellOf[v], { v, d });
  }
  const out: Reduced = { source: [], place: [], triangles: [] };
  const made = new Map<string, number>();
  const vertex = (v: number) => {
    const side = [0, 1, 2].map((a) => (normal[v * 3 + a] > 0 ? 1 : 0)).join('');
    const chart = uv ? `${Math.floor(uv[v * 2] * 16)},${Math.floor(uv[v * 2 + 1] * 16)}` : '';
    const key = `${cellOf[v]}|${bone(v)}|${side}|${chart}`;
    let i = made.get(key);
    if (i === undefined) {
      i = out.source.length;
      made.set(key, i);
      out.source.push(v);
      out.place.push(best.get(cellOf[v])!.v);
    }
    return i;
  };
  const seen = new Set<string>();
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]];
    const p = v.map((x) => best.get(cellOf[x])!.v);
    if (p[0] === p[1] || p[1] === p[2] || p[0] === p[2]) continue;
    // Тот же треугольник второй раз (слиплись соседние) не нужен; обратный — изнанка, его оставляем.
    const low = p.indexOf(Math.min(...p));
    const key = `${p[low]},${p[(low + 1) % 3]},${p[(low + 2) % 3]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const x of v) out.triangles.push(vertex(x));
  }
  return out;
}

const pick = (raw: Uint8Array, size: number, from: number[]) => {
  const out = new Uint8Array(from.length * size);
  from.forEach((v, i) => out.set(raw.subarray(v * size, v * size + size), i * size));
  return out;
};

export interface SummonGlb {
  glb: Glb;
  /** Треугольников по уровням: ближний, дальше, ещё дальше. */
  triangles: number[];
  height: number;
  clips: Record<string, number>;
  bones: string[];
  materials: string[];
}

export function buildSummonGlb(src: Glb): SummonGlb {
  const json = structuredClone(src.json);
  const w = new BinWriter();
  const moved = new Map<number, number>();
  const move = (index: number, target?: number) => {
    let to = moved.get(index);
    if (to === undefined) {
      const { bufferView: _v, byteOffset: _o, ...a } = src.json.accessors[index];
      to = w.add(rawOf(src, index), a, target);
      moved.set(index, to);
    }
    return to;
  };

  if (json.meshes.length !== 1) throw new Error('ждали одну сетку в модели');
  const prims = src.json.meshes[0].primitives;
  json.meshes[0].primitives = prims.map((p) => ({
    ...p,
    attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, a]) => [k, move(a, 34962)])),
    indices: move(p.indices, 34963),
  }));
  let low = Infinity, high = -Infinity;
  for (const p of prims) {
    low = Math.min(low, src.json.accessors[p.attributes.POSITION].min![1]);
    high = Math.max(high, src.json.accessors[p.attributes.POSITION].max![1]);
  }
  const height = high - low;
  const triangles = [prims.reduce((s, p) => s + src.json.accessors[p.indices].count / 3, 0)];

  const meshNode = json.nodes.findIndex((n) => n.mesh === 0);
  const parent = json.nodes.find((n) => n.children?.includes(meshNode));
  if (!parent) throw new Error('сетка должна лежать внутри общего узла');
  LOD_CELLS.forEach((share, level) => {
    const made: Primitive[] = [];
    let count = 0;
    for (const p of prims) {
      const pos = numbersOf(src, p.attributes.POSITION);
      const joints = numbersOf(src, p.attributes.JOINTS_0), weights = numbersOf(src, p.attributes.WEIGHTS_0);
      const bone = (v: number) => {
        let k = 0;
        for (let j = 1; j < 4; j++) if (weights[v * 4 + j] > weights[v * 4 + k]) k = j;
        return joints[v * 4 + k];
      };
      const uv = p.attributes.TEXCOORD_0 === undefined ? null : numbersOf(src, p.attributes.TEXCOORD_0);
      const r = reduce(pos, numbersOf(src, p.attributes.NORMAL), uv, bone, numbersOf(src, p.indices), share * height);
      if (!r.triangles.length) continue; // мелочь (глаза вдали) исчезла целиком — ниже вернём исходную
      const attributes: Record<string, number> = {};
      for (const [name, index] of Object.entries(p.attributes)) {
        const { bufferView: _v, byteOffset: _o, min: _a, max: _b, ...a } = src.json.accessors[index];
        const data = pick(rawOf(src, index), elementBytes(src.json.accessors[index]), name === 'POSITION' ? r.place : r.source);
        const box: { min?: number[]; max?: number[] } = {};
        if (name === 'POSITION') {
          const f = new Float32Array(data.buffer);
          box.min = [0, 1, 2].map((k) => f.reduce((m, x, i) => (i % 3 === k ? Math.min(m, x) : m), Infinity));
          box.max = [0, 1, 2].map((k) => f.reduce((m, x, i) => (i % 3 === k ? Math.max(m, x) : m), -Infinity));
        }
        attributes[name] = w.add(data, { ...a, ...box, count: r.source.length }, 34962);
      }
      const big = r.source.length > 65535;
      const idx = big ? new Uint32Array(r.triangles) : new Uint16Array(r.triangles);
      const indices = w.add(new Uint8Array(idx.buffer), { componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' }, 34963);
      made.push({ attributes, indices, material: p.material });
      count += idx.length / 3;
    }
    // Крошечные светящиеся части (глаза) видны издалека: если упрощение их съело, берём как есть.
    for (const p of json.meshes[0].primitives) {
      if (made.some((m) => m.material === p.material)) continue;
      made.push(p);
      count += w.accessors[p.indices].count / 3;
    }
    const name = `${src.json.meshes[0].name}_lod${level + 1}`;
    json.meshes.push({ name, primitives: made });
    json.nodes.push({ name, mesh: json.meshes.length - 1, skin: json.nodes[meshNode].skin });
    parent.children!.push(json.nodes.length - 1);
    triangles.push(count);
  });

  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = move(s.inverseBindMatrices);
  const clips: Record<string, number> = {};
  for (const a of json.animations ?? []) {
    let end = 0;
    for (const s of a.samplers) {
      end = Math.max(end, src.json.accessors[s.input].max![0]);
      s.input = move(s.input);
      s.output = move(s.output);
    }
    clips[a.name] = Math.round(end * 1000) / 1000;
  }

  json.materials = json.materials.map((m) => {
    const maps = mapsOf(src, m);
    const { baseColorTexture: _b, metallicRoughnessTexture: _r, ...pbr } = m.pbrMetallicRoughness ?? {};
    const { normalTexture: _n, emissiveTexture: _e, ...rest } = m;
    return { ...rest, pbrMetallicRoughness: pbr, extras: { ...m.extras, maps } };
  });
  delete json.images;
  delete json.textures;
  delete json.samplers;
  json.accessors = w.accessors;
  json.bufferViews = w.views;
  const joints = json.skins?.[0].joints ?? [];
  return { glb: { json, bin: w.bin() }, triangles, height, clips, bones: joints.map((j) => json.nodes[j].name!), materials: json.materials.map((m) => m.name) };
}
