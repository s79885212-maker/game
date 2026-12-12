// 3D-модели песочницы из простых фигур three.js (без файлов ассетов):
// гуманоид (маг, союзник), тренировочный манекен (противник), меч, гримуар.
// Перед модели — по −Z (так их поворачивает сцена). Ноги стоят на y = 0.
// Сегментов у сфер и капсул ровно столько, чтобы с 3-го лица не было видно граней: в долине таких
// фигур десятки, и каждый лишний треугольник рисуется дважды — в кадр и в карту теней.

import * as THREE from 'three';

const SKIN = 0xe0b99a;

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function pivot(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * Склеивает фигуры в одну геометрию с цветом в вершинах. Видеокарте дорог каждый вызов отрисовки,
 * а не треугольник: гуманоид из 25 кусков рисовался 25 вызовами (и ещё 25 — в тень), склеенный — 11.
 * items: [{ geometry, matrix, color }]; flat — грани без сглаживания (угловатые камни и деревья).
 */
export function mergeColored(items, { flat = false } = {}) {
  const parts = items.map(({ geometry, matrix }) => {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix);
    if (flat) g.computeVertexNormals(); // у геометрии без индекса нормаль вершины = нормаль грани
    return g;
  });
  const total = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  parts.forEach((g, i) => {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    const { r, g: gr, b } = items[i].color;
    const own = g.attributes.color?.array; // уже склеенная фигура: её цвета умножаются на цвет материала
    for (let k = 0; k < n * 3; k += 3) {
      col[o * 3 + k] = r * (own ? own[k] : 1);
      col[o * 3 + k + 1] = gr * (own ? own[k + 1] : 1);
      col[o * 3 + k + 2] = b * (own ? own[k + 2] : 1);
    }
    o += n;
    g.dispose();
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  return geo;
}

/** Цвет меша для склейки: свой цвет + свечение (emissive), чтобы светящееся осталось ярким. */
export function meshColor(m) {
  const c = m.material.color.clone();
  if (m.material.emissive) c.add(m.material.emissive.clone().multiplyScalar(m.material.emissiveIntensity ?? 1));
  return c;
}

/** Материал для склеенных фигур: цвет из вершин. Lambert дешевле PBR (Standard) и для заглушек неотличим. */
export const vertexColorMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

/** Заменяет меши-детей parent одним склеенным мешем с материалом mat. */
function bakeChildren(parent, mat) {
  const meshes = parent.children.filter((o) => o.isMesh);
  if (!meshes.length) return null;
  const merged = mesh(
    mergeColored(meshes.map((m) => (m.updateMatrix(), { geometry: m.geometry, matrix: m.matrix, color: meshColor(m) }))),
    mat,
  );
  parent.remove(...meshes);
  for (const m of meshes) m.geometry.dispose();
  parent.add(merged);
  return merged;
}

/**
 * Гуманоид ростом ~1,9 м: таз, торс, голова, руки и ноги на шарнирах.
 * Шарниры: плечо → локоть → кисть (к кисти крепится оружие), бедро → колено.
 * part: 'body' — меши, которые скрываются от 1-го лица (руки остаются видны).
 */
export function makeHumanoid(color) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.45), roughness: 0.8 });
  const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.6 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 0.9 });
  const body = [];
  const add = (parent, m) => {
    parent.add(m);
    body.push(m);
    return m;
  };

  // Ноги: бедро → колено → стопа.
  const legs = [];
  const knees = [];
  for (const side of [-1, 1]) {
    const hip = pivot(group, side * 0.12, 0.95, 0);
    add(hip, mesh(new THREE.CapsuleGeometry(0.085, 0.3, 2, 8), dark, 0, -0.22, 0));
    const knee = pivot(hip, 0, -0.45, 0);
    add(knee, mesh(new THREE.CapsuleGeometry(0.075, 0.3, 2, 8), dark, 0, -0.2, 0));
    add(knee, mesh(new THREE.BoxGeometry(0.13, 0.08, 0.26), leather, 0, -0.44, -0.05));
    legs.push(hip);
    knees.push(knee);
  }

  // Верх тела отдельной группой: её можно поворачивать при замахе.
  const upper = pivot(group, 0, 0.98, 0);
  add(upper, mesh(new THREE.BoxGeometry(0.36, 0.2, 0.22), dark, 0, 0.02, 0));
  const torso = add(upper, mesh(new THREE.CapsuleGeometry(0.2, 0.28, 3, 10), mat, 0, 0.36, 0));
  torso.scale.set(1.15, 1, 0.72);
  add(upper, mesh(new THREE.BoxGeometry(0.4, 0.06, 0.25), leather, 0, 0.12, 0)); // пояс
  add(upper, mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8), skin, 0, 0.7, 0));
  const head = add(upper, mesh(new THREE.SphereGeometry(0.14, 12, 9), skin, 0, 0.83, 0));
  head.scale.set(0.95, 1.08, 1);
  // Волосы/капюшон цвета одежды и глаза — чтобы было видно, куда смотрит.
  const hood = add(upper, mesh(new THREE.SphereGeometry(0.152, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), mat, 0, 0.86, 0.015));
  hood.scale.set(1, 1.05, 1.05);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1b1f2a });
  for (const side of [-1, 1]) add(upper, mesh(new THREE.BoxGeometry(0.035, 0.025, 0.01), eyeMat, side * 0.05, 0.84, -0.135));

  // Руки: плечо → локоть → кисть. Кисть — точка крепления предметов.
  const arms = [];
  const elbows = [];
  const hands = [];
  for (const side of [-1, 1]) {
    const shoulder = pivot(upper, side * 0.27, 0.58, 0);
    shoulder.add(mesh(new THREE.SphereGeometry(0.085, 8, 6), mat));
    shoulder.add(mesh(new THREE.CapsuleGeometry(0.062, 0.2, 2, 8), mat, 0, -0.15, 0));
    const elbow = pivot(shoulder, 0, -0.3, 0);
    elbow.add(mesh(new THREE.CapsuleGeometry(0.055, 0.18, 2, 8), skin, 0, -0.13, 0));
    const hand = pivot(elbow, 0, -0.29, 0);
    hand.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), skin));
    arms.push(shoulder);
    elbows.push(elbow);
    hands.push(hand);
  }
  // Склеиваем куски на каждом шарнире: поза по-прежнему гнёт шарниры, а вызовов отрисовки в 2 раза меньше.
  // Общий материал белый — цвет в вершинах; вспышка урона (e.mat.color) тонирует всю фигуру.
  const baked = vertexColorMaterial();
  const bodyBaked = [...legs, ...knees, upper].map((p) => bakeChildren(p, baked));
  for (const p of [...arms, ...elbows, ...hands]) bakeChildren(p, baked);
  body.length = 0;
  body.push(...bodyBaked);
  return { group, mat: baked, upper, arms, elbows, hands, legs, knees, body };
}

/**
 * Тренировочный манекен: подставка, столб, мешковина, перекладина-руки,
 * голова-мешок и нарисованная мишень на груди.
 */
export function makeMannequin() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xb79c6c, roughness: 1 }); // мешковина
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.9 });
  const rope = new THREE.MeshStandardMaterial({ color: 0x8a7350, roughness: 1 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xb8322a, roughness: 0.8, side: THREE.DoubleSide });

  group.add(mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.1, 12), wood, 0, 0.05, 0));
  for (const r of [0, Math.PI / 2]) {
    const foot = mesh(new THREE.BoxGeometry(0.95, 0.07, 0.1), wood, 0, 0.12, 0);
    foot.rotation.y = r + Math.PI / 4;
    group.add(foot);
  }
  group.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.0, 6), wood, 0, 0.6, 0));
  const torso = mesh(new THREE.CapsuleGeometry(0.25, 0.42, 3, 10), mat, 0, 1.2, 0);
  torso.scale.z = 0.8;
  group.add(torso);
  // Верёвки, которыми стянут мешок.
  for (const y of [0.98, 1.45]) {
    const band = mesh(new THREE.TorusGeometry(0.2, 0.018, 4, 14), rope, 0, y, 0);
    band.rotation.x = Math.PI / 2;
    group.add(band);
  }
  // Перекладина-руки с обмотками на концах.
  const bar = mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.25, 6), wood, 0, 1.38, 0);
  bar.rotation.z = Math.PI / 2;
  group.add(bar);
  for (const side of [-1, 1]) group.add(mesh(new THREE.SphereGeometry(0.085, 8, 6), mat, side * 0.62, 1.38, 0));
  const head = mesh(new THREE.SphereGeometry(0.17, 10, 8), mat, 0, 1.72, 0);
  head.scale.y = 1.12;
  group.add(head);
  const neck = mesh(new THREE.TorusGeometry(0.075, 0.02, 4, 10), rope, 0, 1.55, 0);
  neck.rotation.x = Math.PI / 2;
  group.add(neck);
  // Мишень на груди (спереди, −Z).
  const ring = mesh(new THREE.RingGeometry(0.1, 0.14, 16), paint, 0, 1.24, -0.205);
  const dot = mesh(new THREE.CircleGeometry(0.045, 10), paint, 0, 1.24, -0.205);
  ring.rotation.y = dot.rotation.y = Math.PI;
  group.add(ring, dot);
  // Манекен не гнётся — весь склеивается в один меш (было 16 вызовов отрисовки).
  const baked = vertexColorMaterial();
  bakeChildren(group, baked);
  return { group, mat: baked };
}

/**
 * Меч по описанию оружия из data/weapons.json: длина клинка, цвет, свечение.
 * Начало координат — рукоять, клинок смотрит по +Y. tip — точка на конце клинка.
 */
export function makeSword(weapon) {
  // Вид оружия (weapons.json → kinds → model): лук и щит — свои фигуры, остальное — клинок.
  if (weapon.model === 'bow') return makeBow(weapon);
  if (weapon.model === 'shield') return makeShield(weapon);
  if (weapon.model === 'staff') return makeStaff(weapon);
  const group = new THREE.Group();
  const len = weapon.length;
  const bladeMat = new THREE.MeshStandardMaterial({
    color: weapon.color,
    metalness: 0.75,
    roughness: 0.25,
    emissive: new THREE.Color(weapon.glow ?? '#000000'),
    emissiveIntensity: weapon.glow ? 0.6 : 0,
  });
  const steel = new THREE.MeshStandardMaterial({ color: 0x6c6f76, metalness: 0.8, roughness: 0.35 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.9 });
  const width = len > 1.2 ? 0.085 : 0.06;
  group.add(mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.2 * (len > 1.2 ? 1.6 : 1), 8), grip, 0, 0, 0));
  group.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), steel, 0, -0.11 * (len > 1.2 ? 1.6 : 1), 0));
  group.add(mesh(new THREE.BoxGeometry(width * 3.4, 0.035, 0.05), steel, 0, 0.11, 0));
  const blade = mesh(new THREE.BoxGeometry(width, len, 0.014), bladeMat, 0, 0.13 + len / 2, 0);
  const tipGeo = new THREE.ConeGeometry(width / 1.41, width * 1.3, 4);
  const tipMesh = mesh(tipGeo, bladeMat, 0, 0.13 + len + width * 0.65, 0);
  tipMesh.rotation.y = Math.PI / 4;
  tipMesh.scale.z = 0.25;
  group.add(blade, tipMesh);
  const tip = pivot(group, 0, 0.13 + len, 0);
  const mid = pivot(group, 0, 0.13 + len * 0.55, 0);
  return { group, bladeMat, tip, mid, length: len };
}

/** Посох (предмет мага и оружие): длинное древко и светящееся навершие. tip и mid — для искр, как у клинка. */
function makeStaff(weapon) {
  const group = new THREE.Group();
  const len = weapon.length;
  const wood = new THREE.MeshStandardMaterial({ color: weapon.color, roughness: 0.85 });
  // bladeMat — то, что светится при зачаровании (сцена меняет его излучение): у посоха это навершие.
  const bladeMat = new THREE.MeshStandardMaterial({
    color: weapon.glow ?? weapon.color,
    roughness: 0.3,
    emissive: new THREE.Color(weapon.glow ?? '#000000'),
    emissiveIntensity: weapon.glow ? 0.7 : 0,
  });
  // Держат за середину: древко идёт и вниз, и вверх от кулака.
  group.add(mesh(new THREE.CylinderGeometry(0.022, 0.026, len, 8), wood, 0, len * 0.25, 0));
  group.add(mesh(new THREE.SphereGeometry(0.055, 12, 10), bladeMat, 0, len * 0.75 + 0.04, 0));
  const tip = pivot(group, 0, len * 0.75 + 0.04, 0);
  const mid = pivot(group, 0, len * 0.5, 0);
  return { group, bladeMat, tip, mid, length: len };
}

/** Лук: дуга из половины тора и тетива. tip и mid — для искр, как у клинка. */
function makeBow(weapon) {
  const group = new THREE.Group();
  const len = weapon.length;
  const bladeMat = new THREE.MeshStandardMaterial({ color: weapon.color, roughness: 0.7, emissive: new THREE.Color('#000000'), emissiveIntensity: 0 });
  const arc = mesh(new THREE.TorusGeometry(len / 2, 0.022, 6, 20, Math.PI), bladeMat, 0, 0, 0);
  arc.rotation.z = -Math.PI / 2;
  arc.position.x = -len * 0.12;
  const string = mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 4), new THREE.MeshBasicMaterial({ color: 0xe8e2d0 }), -len * 0.12, 0, 0);
  group.add(arc, string);
  group.rotation.y = Math.PI / 2;
  const tip = pivot(group, -len * 0.12, len / 2, 0);
  const mid = pivot(group, len * 0.38, 0, 0);
  return { group, bladeMat, tip, mid, length: len };
}

/** Щит: круглый диск с умбоном. tip и mid — край и центр. */
function makeShield(weapon) {
  const group = new THREE.Group();
  const r = weapon.length / 2;
  const bladeMat = new THREE.MeshStandardMaterial({ color: weapon.color, roughness: 0.8, emissive: new THREE.Color('#000000'), emissiveIntensity: 0 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a8f98, metalness: 0.8, roughness: 0.35 });
  const disk = mesh(new THREE.CylinderGeometry(r, r, 0.04, 20), bladeMat, 0, 0.12, 0.06);
  disk.rotation.x = Math.PI / 2;
  const boss = mesh(new THREE.SphereGeometry(r * 0.22, 10, 8), steel, 0, 0.12, 0.09);
  group.add(disk, boss);
  const tip = pivot(group, 0, 0.12 + r, 0.06);
  const mid = pivot(group, 0, 0.12, 0.1);
  return { group, bladeMat, tip, mid, length: r * 2 };
}

/**
 * Гримуар: две обложки на корешке и блок страниц. setOpen(k): 0 — закрыт, 1 — раскрыт.
 * Страницы светятся цветом энергии во время каста (pageMat.emissive).
 */
export function makeGrimoire() {
  const group = new THREE.Group();
  const cover = new THREE.MeshStandardMaterial({ color: 0x5b2333, roughness: 0.7 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd6a94a, metalness: 0.7, roughness: 0.3 });
  const pageMat = new THREE.MeshStandardMaterial({ color: 0xf1e6c8, roughness: 0.9, emissive: new THREE.Color(0x000000) });
  // Корешок — вдоль Y, страницы обращены к −Z.
  const W = 0.17;
  const H = 0.24;
  group.add(mesh(new THREE.BoxGeometry(0.06, H, 0.02), cover, 0, 0, 0.006));
  const halves = [-1, 1].map((side) => {
    // Петля чуть в стороне от корешка, чтобы закрытые обложки не пересекались.
    const hinge = pivot(group, side * 0.025, 0, 0);
    const c = mesh(new THREE.BoxGeometry(W, H, 0.012), cover, (side * W) / 2, 0, 0);
    const pages = mesh(new THREE.BoxGeometry(W * 0.94, H * 0.92, 0.012), pageMat, (side * W) / 2, 0, -0.013);
    const emblem = mesh(new THREE.CircleGeometry(0.035, 12), gold, (side * W) / 2, 0, 0.007);
    hinge.add(c, pages, emblem);
    return { hinge, side };
  });
  // Страницы смотрят в −Z. Закрыт: половины сложены страницами друг к другу; раскрыт: почти плоско.
  function setOpen(k) {
    for (const { hinge, side } of halves) hinge.rotation.y = side * ((Math.PI / 2) * (1 - k) + 0.15 * k);
  }
  setOpen(0);
  return { group, pageMat, setOpen };
}

// ---------- виды из данных: фигуры размером 1×1×1, низ на нуле ----------
// Из них собираются объекты долины (props.json → kinds → parts) и враги (combat.json → enemies → parts).
export const UNIT_GEOMETRY = {
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 8).translate(0, 0.5, 0),
  cone: () => new THREE.ConeGeometry(0.5, 1, 8).translate(0, 0.5, 0),
  // Икосаэдр без деления (20 граней): кроны и кусты — самые частые объекты, у деления 1 граней в 4 раза больше.
  sphere: () => new THREE.IcosahedronGeometry(0.5, 0).translate(0, 0.5, 0),
  rock: () => new THREE.DodecahedronGeometry(0.5, 0).translate(0, 0.5, 0),
  box: () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  // Четырёхгранный конус, повёрнутый так, чтобы основание легло квадратом 1×1 — крыша над box.
  roof: () => new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0),
};

/**
 * Части вида ({ shape, size, x, y, z, color, glow }) → одна геометрия с цветом в вершинах.
 * unit(shape) — фигура 1×1×1 (можно передать кэш, чтобы не строить одну фигуру много раз).
 */
export function partsGeometry(parts, unit = (shape) => UNIT_GEOMETRY[shape]()) {
  const items = parts.map((part) => ({
    geometry: unit(part.shape),
    matrix: new THREE.Matrix4().compose(
      new THREE.Vector3(part.x ?? 0, part.y ?? 0, part.z ?? 0),
      new THREE.Quaternion(),
      new THREE.Vector3(...part.size),
    ),
    // Свечение (glow) — просто ярче цвет: заглушкам хватает.
    color: new THREE.Color(part.color).multiplyScalar(1 + (part.glow ?? 0)),
  }));
  return mergeColored(items, { flat: true });
}
