// Существа долины на экране: мирные (росолени, мохоспины), модели врагов (волки, болотники) поверх их
// сущностей из valley-enemies.js, рои рунных мотыльков и добыча на земле. Поведение мирных и мотыльков —
// ядро src/world/fauna.ts (то же, что в тестах и Unity): здесь только картинка и клипы (clipOf).
// Где кто живёт — src/world/creatures.ts (data/creatures.json), модели — npm run models creatures
// (art/models/creatures/*.glb: скелет, плавная привязка, анимации). Нет файлов моделей — существ не видно,
// враги остаются фигурами-заглушками.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { clipOf, mothAt } from './world/fauna.js';

/** Загружает уровни всех видов: Map вид → [{ gltf, from }] (по возрастанию дальности) и мотылька (или null). */
export async function loadCreatureModels(artBase, data) {
  const loader = new GLTFLoader();
  const root = artBase.replace(/\/$/, '');
  const load = (file) =>
    loader.loadAsync(`${root}/${file}.glb`).catch((err) => {
      console.warn(`Модель существа ${file}.glb не загрузилась.`, err);
      return null;
    });
  const out = new Map();
  await Promise.all(
    Object.entries(data.species).map(async ([id, s]) => {
      const levels = await Promise.all(s.lods.map((l, k) => load(`${s.file}_lod${k}`).then((gltf) => gltf && { gltf, from: l.distance })));
      if (levels[0]) out.set(id, levels.filter(Boolean));
    }),
  );
  const moth = await load(data.moth.file);
  return { species: out, moth };
}

const SOUTH_FACING = 0; // модели смотрят на +z; у фигур врагов «лицо» на −z — им поворот на π

/** Один экземпляр существа: копии всех уровней под общим узлом, у каждого уровня свой микшер. */
function makeInstance(levels) {
  const root = new THREE.Group();
  const lods = levels.map(({ gltf, from }) => {
    const scene = cloneSkinned(gltf.scene);
    const mats = [];
    scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.frustumCulled = false; // кости двигают вершины за пределы рамки привязки
      // Свой материал на экземпляр: вспышка от удара красит только этого врага.
      o.material = o.material.clone();
      mats.push({ mat: o.material, base: o.material.color.clone() });
    });
    scene.visible = false;
    root.add(scene);
    const mixer = new THREE.AnimationMixer(scene);
    const actions = new Map(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
    for (const [name, a] of actions) {
      const loop = gltf.animations.find((c) => c.name === name)?.userData?.loop ?? !['attack', 'hurt', 'death', 'hide', 'rest'].includes(name);
      if (!loop) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
    }
    return { scene, mixer, actions, mats, from, current: null };
  });
  return { root, lods, level: -1, clip: 'idle', since: 0 };
}

/** Включить клип (плавно, fade секунд); once — проиграть заново, даже если уже идёт. */
function play(inst, name, fade = 0.25, once = false) {
  if (inst.clip === name && !once) return;
  inst.clip = name;
  for (const l of inst.lods) startClip(l, name, fade, once);
}
/** Клипа нет у вида — берётся похожий: болотник не бегает, а идёт; мохоспин не настораживается, а стоит. */
const FALLBACK = { run: 'walk', alert: 'idle', graze: 'idle', hide: 'idle', hurt: 'idle', rest: 'idle', eat: 'graze', death: 'idle' };
function startClip(l, name, fade, once) {
  const next = l.actions.get(name) ?? l.actions.get(FALLBACK[name]) ?? l.actions.get('idle');
  if (!next) return;
  if (l.current === next && !once) return;
  next.reset().setEffectiveWeight(1).fadeIn(fade).play();
  if (l.current && l.current !== next) l.current.fadeOut(fade);
  l.current = next;
}

/** Показать уровень по расстоянию до камеры; -1 — существо за туманом (не рисуется, анимация стоит). */
function pickLevel(inst, dist, far) {
  let level = -1;
  if (dist < far) for (let k = 0; k < inst.lods.length; k++) if (dist >= inst.lods[k].from) level = k;
  if (level !== inst.level) {
    inst.lods.forEach((l, k) => (l.scene.visible = k === level));
    // Новый уровень подхватывает тот же клип с того же места.
    if (level >= 0) {
      const l = inst.lods[level];
      const old = inst.lods[inst.level]?.current;
      startClip(l, inst.clip, 0, true);
      if (old && l.current) l.current.time = old.time;
    }
    inst.level = level;
  }
  return level;
}

/**
 * places — { creatures, swarms } (src/world/creatures.ts, координаты области), models — loadCreatureModels,
 * enemies — сущности valley-enemies.js (у каждой core и group), data — data/creatures.json,
 * fauna — жизнь мирных (src/world/fauna.ts → createFauna по тем же places) или null: тогда стоят на месте,
 * groundAt(x, z) — высота в координатах сцены, ax/az — сдвиг сцены, far — дальность видимости, м,
 * corpse — сколько секунд лежит павший враг (combat.json → ai.corpse).
 */
export function createCreatureView({ places, models, enemies, data, fauna = null, ax, az, groundAt, far, corpse = 20 }) {
  const group = new THREE.Group();
  group.name = 'creatures';
  const tmp = new THREE.Vector3();

  // ---------- мирные ----------
  // Положение, поворот и клип — из ядра (fauna): здесь только плавный поворот и смена клипов.
  const peaceful = [];
  places.creatures.forEach((c, i) => {
    const levels = models.species.get(c.species);
    if (!levels) return;
    const inst = makeInstance(levels);
    inst.root.scale.setScalar(c.scale);
    const x = c.x - ax, z = c.z - az;
    inst.root.position.set(x, groundAt(x, z), z);
    inst.root.rotation.y = c.rot;
    group.add(inst.root);
    peaceful.push({ c, inst, animal: fauna?.byId(`${c.species}:${i}`) ?? null, deaths: 0 });
  });

  function steerAnimal(p, t, dt) {
    const { inst, animal: a } = p;
    const pos = inst.root.position;
    pos.x = a.x - ax;
    pos.z = a.z - az;
    pos.y = groundAt(pos.x, pos.z);
    let turn = a.yaw - inst.root.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    inst.root.rotation.y += turn * Math.min(1, dt * (a.mode === 'flee' ? 8 : 4));
    const clip = clipOf(a, t);
    // Ранение и смерть — проиграть заново (второй удар подряд — снова вздрогнуть); пал и ожил — с начала.
    if (a.deaths !== p.deaths) {
      p.deaths = a.deaths;
      play(inst, 'death', 0.15, true);
    } else if (clip === 'hurt' && inst.clip !== 'hurt') play(inst, 'hurt', 0.08, true);
    else if (clip !== 'hurt') play(inst, clip, clip === 'run' ? 0.15 : 0.3);
  }

  // ---------- враги: модель поверх сущности ----------
  const foes = [];
  const enemyModel = new Map(Object.entries(data.species).filter(([, s]) => s.enemy).map(([id, s]) => [s.enemy, id]));
  for (const e of enemies) {
    const id = enemyModel.get(e.core.type.id);
    const levels = id && models.species.get(id);
    if (!levels) continue;
    const inst = makeInstance(levels);
    group.add(inst.root);
    foes.push({ e, inst, last: new THREE.Vector3(), mode: '', hp: e.core.hp, hurtUntil: 0 });
  }
  /** Сущности врагов, у которых есть модель: фигуры-заглушки им не нужны (кроме прицела). */
  const modeled = new Set(foes.map((f) => f.e));

  function steerFoe(f, t, dt) {
    const { e, inst } = f;
    const c = e.core;
    const g = e.group;
    inst.root.position.copy(g.position);
    // У фигур «лицо» на −z, у моделей на +z.
    inst.root.rotation.y = g.rotation.y + Math.PI + SOUTH_FACING;
    const speed = f.last.distanceTo(g.position) / Math.max(dt, 1e-3);
    f.last.copy(g.position);
    if (c.mode !== f.mode) {
      if (c.mode === 'windup') play(inst, 'attack', 0.1, true);
      if (c.mode === 'dead') play(inst, 'death', 0.15, true);
      f.mode = c.mode;
    }
    if (c.hp < f.hp - 0.5 && c.mode !== 'dead') {
      play(inst, 'hurt', 0.08, true);
      f.hurtUntil = t + 0.45;
    }
    f.hp = c.hp;
    if (c.mode === 'dead' || c.mode === 'windup' || t < f.hurtUntil) return;
    if (inst.clip === 'attack' && inst.lods[Math.max(0, inst.level)]?.current?.isRunning()) return;
    // Волк у туши ест; клип есть не у всех врагов — play() возьмёт запасной.
    play(inst, speed > 3.2 ? 'run' : speed > 0.3 ? 'walk' : c.mode === 'feed' ? 'eat' : c.mode === 'chase' ? 'alert' : 'idle');
    // Вспышка от удара: оттенок сущности умножает цвет материала.
    for (const l of inst.lods) for (const m of l.mats) m.mat.color.copy(m.base).multiply(e.mat.color);
  }

  // ---------- мотыльки ----------
  // Орбиты, разлёт от героя и свечение — ядро (fauna: mothOrbits, mothAt, glow); без ядра рой просто кружит.
  let mothMesh = null;
  const swarmOrbits = [];
  if (models.moth) {
    const geos = [];
    models.moth.scene.updateMatrixWorld(true);
    models.moth.scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
      // Цвет краски — в цвет вершин: у мотылька одна общая светящаяся краска.
      const col = o.material.color;
      const a = g.attributes.color;
      for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * col.r * 1.6, a.getY(i) * col.g * 1.6, a.getZ(i) * col.b * 1.6);
      g.applyMatrix4(o.matrixWorld);
      geos.push(g.index ? g.toNonIndexed() : g);
    });
    const merged = mergeGeos(geos);
    const count = places.swarms.reduce((s, w) => s + w.count, 0);
    mothMesh = new THREE.InstancedMesh(merged, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }), Math.max(1, count));
    mothMesh.name = 'creatures:moths';
    mothMesh.frustumCulled = false;
    mothMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mothMesh);
    places.swarms.forEach((w, i) => {
      const orbits =
        fauna?.orbits[i] ??
        Array.from({ length: w.count }, () => ({ r: w.radius * (0.35 + 0.65 * Math.random()), h: w.height[0] + Math.random() * (w.height[1] - w.height[0]), ph: Math.random() * Math.PI * 2, sp: 0.3 + Math.random() * 0.5, flap: Math.random() * 10 }));
      swarmOrbits.push(orbits);
    });
  }
  const STILL_MOTHS = { spread: 1.2, lift: 2 };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const at = { x: 0, y: 0, z: 0, yaw: 0, flap: 0 };
  function updateMoths(t, camera) {
    if (!mothMesh) return;
    let any = false;
    let i = 0;
    const wide = fauna ? fauna.wide : 1;
    // Свечение: днём glow.day, ночью ярче (glow.night); краска в вершинах рассчитана на дневное.
    if (fauna) mothMesh.material.color.setScalar(fauna.glow / data.behavior.moths.glow.day);
    places.swarms.forEach((w, si) => {
      const cx = w.x - ax, cz = w.z - az;
      const show = (cx - camera.x) ** 2 + (cz - camera.z) ** 2 <= far * far;
      for (const o of swarmOrbits[si]) {
        if (!show) {
          mothMesh.setMatrixAt(i++, hidden);
          continue;
        }
        any = true;
        mothAt(w, o, t, fauna ? fauna.scatter[si] : 0, wide, fauna ? data.behavior.moths : STILL_MOTHS, at);
        q.setFromAxisAngle(up, at.yaw);
        const pulse = 1.4 + 0.25 * Math.sin(t * 2 + o.ph);
        s3.set(at.flap * pulse, pulse, pulse);
        tmp.set(at.x - ax, at.y, at.z - az);
        m4.compose(tmp, q, s3);
        mothMesh.setMatrixAt(i++, m4);
      }
    });
    mothMesh.visible = any;
    mothMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    modeled,
    /** Мирные с поведением: существо ядра и узел сцены (в него целятся, над ним подписи). */
    animals: peaceful.filter((p) => p.animal).map((p) => ({ animal: p.animal, group: p.inst.root, name: data.species[p.c.species]?.name ?? p.c.species })),
    /**
     * Каждый кадр, после шага fauna: t, dt — секунды; camera — позиция камеры.
     * Анимация идёт только у тех, кто ближе far: остальные не рисуются.
     */
    update(t, dt, camera) {
      for (const p of peaceful) {
        if (p.animal) steerAnimal(p, t, dt);
        // Туша лежит corpse с, потом исчезает до оживления.
        const gone = p.animal && !fauna.corpseShown(p.animal, t);
        const lvl = pickLevel(p.inst, gone ? Infinity : p.inst.root.position.distanceTo(camera), far);
        if (lvl >= 0) p.inst.lods[lvl].mixer.update(dt);
      }
      for (const f of foes) {
        const hide = f.e.core.mode === 'dead' && t - f.e.core.deadAt > corpse;
        const lvl = hide ? pickLevel(f.inst, Infinity, far) : pickLevel(f.inst, f.e.group.position.distanceTo(camera), far);
        steerFoe(f, t, dt);
        if (lvl >= 0) f.inst.lods[lvl].mixer.update(dt);
      }
      updateMoths(t, camera);
    },
  };
}

/** Склеить неиндексированные геометрии с position, normal, color. */
function mergeGeos(geos) {
  const total = geos.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arr = new Float32Array(total * 3);
    let off = 0;
    for (const g of geos) {
      arr.set(g.attributes[name].array, off);
      off += g.attributes[name].count * 3;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}

/**
 * Добыча на земле (src/world/loot.ts): каждый предмет — маленький светящийся ромб своего цвета (loot.json → items),
 * покачивается над землёй, чтобы его было видно в траве. До max предметов сразу.
 */
export function createLootView({ loot, ax, az, groundAt, max = 96 }) {
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ toneMapped: false }), max);
  mesh.name = 'loot';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  const colors = new Map(Object.entries(loot.data.items).map(([id, it]) => [id, new THREE.Color(it.color)]));
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  return {
    group: mesh,
    update(t) {
      const n = Math.min(max, loot.drops.length);
      for (let i = 0; i < n; i++) {
        const d = loot.drops[i];
        const x = d.x - ax;
        const z = d.z - az;
        p.set(x, groundAt(x, z) + 0.35 + Math.sin(t * 2.4 + d.id) * 0.08, z);
        q.setFromAxisAngle(up, t * 1.5 + d.id);
        m4.compose(p, q, one);
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, colors.get(d.item) ?? one);
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
