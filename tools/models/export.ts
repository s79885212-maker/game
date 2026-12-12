// Запись модели в файлы: .glb (веб-песочница, Blender, Meshy, Mixamo) и .obj + .mtl (Unity без пакетов).
// GLB — один файл: сетка, цвет в вершинах, материалы по отделке, у манекена — скелет.
// OBJ — сетка и материалы по цветам палитры (цвета вершин OBJ не умеет).

import type { Finish, Model, Piece } from './mesh.ts';
import { hexToRgb, toLinear } from './mesh.ts';

/** Свойства материала glTF для отделки (docs/art/style-guide.md: мокрое и дёготь блестят, металл — металл). */
const FINISH: Record<Finish, { metallic: number; roughness: number }> = {
  matte: { metallic: 0, roughness: 0.9 },
  gloss: { metallic: 0, roughness: 0.3 },
  metal: { metallic: 0.65, roughness: 0.4 },
  glow: { metallic: 0, roughness: 0.6 },
};

/** Ключ материала: у светящегося — свой цвет свечения, остальные делят материал по отделке. */
const materialKey = (p: Piece) => {
  const f = p.paint.finish ?? 'matte';
  return f === 'glow' ? `glow_${p.paint.color.slice(1)}` : f;
};

/** Куски, сгруппированные по материалу, в порядке первого появления. */
function groupByMaterial(m: Model): Map<string, Piece[]> {
  const groups = new Map<string, Piece[]>();
  for (const p of m.pieces) {
    const key = materialKey(p);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  return groups;
}

// ---------- GLB ----------

export function toGlb(m: Model): Buffer {
  const chunks: Buffer[] = [];
  let offset = 0;
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  /** Кладёт массив в общий буфер (выровнено по 4 байта) и возвращает номер accessor. */
  const push = (data: Float32Array | Uint16Array | Uint32Array | Uint8Array, acc: Record<string, unknown>, target: number) => {
    const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (buf.length % 4)) % 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
    chunks.push(buf, Buffer.alloc(pad));
    offset += buf.length + pad;
    accessors.push({ bufferView: bufferViews.length - 1, ...acc });
    return accessors.length - 1;
  };

  const materials: object[] = [];
  const primitives: object[] = [];
  const skinned = !!m.bones?.length;
  for (const [key, pieces] of groupByMaterial(m)) {
    const finish = (pieces[0].paint.finish ?? 'matte') as Finish;
    const lin = hexToRgb(pieces[0].paint.color).map(toLinear);
    materials.push({
      name: key,
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: FINISH[finish].metallic, roughnessFactor: FINISH[finish].roughness },
      ...(finish === 'glow' ? { emissiveFactor: lin } : {}),
    });
    const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], joints: number[] = [], weights: number[] = [];
    for (const p of pieces) {
      const base = pos.length / 3;
      const c = hexToRgb(p.paint.color).map(toLinear);
      pos.push(...p.p);
      nor.push(...p.n);
      for (let k = 0; k < p.p.length / 3; k++) {
        col.push(...c);
        if (skinned) {
          joints.push(p.bone, 0, 0, 0);
          weights.push(1, 0, 0, 0);
        }
      }
      for (const i of p.i) idx.push(base + i);
    }
    const count = pos.length / 3;
    const min = [0, 1, 2].map((a) => Math.min(...pos.filter((_, k) => k % 3 === a)));
    const max = [0, 1, 2].map((a) => Math.max(...pos.filter((_, k) => k % 3 === a)));
    const attributes: Record<string, number> = {
      POSITION: push(new Float32Array(pos), { componentType: 5126, count, type: 'VEC3', min, max }, 34962),
      NORMAL: push(new Float32Array(nor), { componentType: 5126, count, type: 'VEC3' }, 34962),
      COLOR_0: push(new Float32Array(col), { componentType: 5126, count, type: 'VEC3' }, 34962),
    };
    if (skinned) {
      attributes.JOINTS_0 = push(new Uint8Array(joints), { componentType: 5121, count, type: 'VEC4' }, 34962);
      attributes.WEIGHTS_0 = push(new Float32Array(weights), { componentType: 5126, count, type: 'VEC4' }, 34962);
    }
    const big = count > 65535;
    const indices = push(big ? new Uint32Array(idx) : new Uint16Array(idx), { componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' }, 34963);
    primitives.push({ attributes, indices, material: materials.length - 1 });
  }

  const nodes: Record<string, unknown>[] = [{ name: m.name, mesh: 0 }];
  const scene = [0];
  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'OPENFW tools/models.ts' },
    scene: 0,
    scenes: [{ nodes: scene }],
    nodes,
    meshes: [{ name: m.name, primitives }],
    materials,
    accessors,
    bufferViews,
  };
  if (skinned) {
    // Кости: узел на каждую, сдвиг — от начала родителя. Поза привязки — без поворотов (T-поза),
    // поэтому обратная матрица привязки — просто сдвиг на −head.
    const bones = m.bones!;
    const first = nodes.length;
    bones.forEach((b) => {
      const ph = b.parent >= 0 ? bones[b.parent].head : [0, 0, 0];
      nodes.push({ name: b.name, translation: [b.head[0] - ph[0], b.head[1] - ph[1], b.head[2] - ph[2]] });
    });
    bones.forEach((b, k) => {
      if (b.parent >= 0) ((nodes[first + b.parent].children ??= []) as number[]).push(first + k);
    });
    const ibm = new Float32Array(bones.length * 16);
    bones.forEach((b, k) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.head[0], -b.head[1], -b.head[2], 1], k * 16));
    const inverseBindMatrices = push(ibm, { componentType: 5126, count: bones.length, type: 'MAT4' }, 0);
    delete (bufferViews[bufferViews.length - 1] as { target?: number }).target; // у матриц target не ставится
    json.skins = [{ name: 'skeleton', inverseBindMatrices, joints: bones.map((_, k) => first + k), skeleton: first }];
    nodes[0].skin = 0;
    bones.forEach((b, k) => b.parent < 0 && scene.push(first + k));
  }
  const bin = Buffer.concat(chunks);
  json.buffers = [{ byteLength: bin.length }];

  let text = Buffer.from(JSON.stringify(json), 'utf8');
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8);
  const chunk = (type: number, data: Buffer) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(data.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, data]);
  };
  return Buffer.concat([header, chunk(0x4e4f534a, text), chunk(0x004e4942, bin)]);
}

// ---------- OBJ + MTL ----------

/** Материал OBJ — по цвету и отделке: Unity делает из каждого свой материал. */
const objMaterial = (p: Piece) => `${p.paint.finish ?? 'matte'}_${p.paint.color.slice(1).toLowerCase()}`;

export function toObj(m: Model, mtlFile: string): { obj: string; mtl: string } {
  const f = (v: number) => (Math.abs(v) < 5e-7 ? '0' : v.toFixed(5).replace(/\.?0+$/, ''));
  const lines = [`# ${m.name} — сгенерировано npm run models (tools/models.ts). Метры, y — вверх, лицо — на +z.`, `mtllib ${mtlFile}`, `o ${m.name}`];
  const mats = new Map<string, Piece>();
  let base = 1;
  for (const p of m.pieces) {
    const name = objMaterial(p);
    if (!mats.has(name)) mats.set(name, p);
    for (let k = 0; k < p.p.length; k += 3) lines.push(`v ${f(p.p[k])} ${f(p.p[k + 1])} ${f(p.p[k + 2])}`);
    for (let k = 0; k < p.n.length; k += 3) lines.push(`vn ${f(p.n[k])} ${f(p.n[k + 1])} ${f(p.n[k + 2])}`);
    lines.push(`usemtl ${name}`);
    for (let k = 0; k < p.i.length; k += 3) {
      const [a, b, c] = [p.i[k] + base, p.i[k + 1] + base, p.i[k + 2] + base];
      lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
    }
    base += p.p.length / 3;
  }
  const mtl = ['# Материалы — цвета палитры docs/art/style-guide.md'];
  for (const [name, p] of mats) {
    const [r, g, b] = hexToRgb(p.paint.color).map((v) => v.toFixed(4));
    const finish = p.paint.finish ?? 'matte';
    const shiny = finish === 'gloss' || finish === 'metal';
    mtl.push('', `newmtl ${name}`, `Kd ${r} ${g} ${b}`, 'Ka 0 0 0', shiny ? 'Ks 0.5 0.5 0.5' : 'Ks 0 0 0', `Ns ${shiny ? 120 : 10}`);
    if (finish === 'glow') mtl.push(`Ke ${r} ${g} ${b}`);
    mtl.push('d 1', 'illum 2');
  }
  return { obj: lines.join('\n') + '\n', mtl: mtl.join('\n') + '\n' };
}
