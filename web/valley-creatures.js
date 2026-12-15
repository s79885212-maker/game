// Существа долины на экране: мирные (росолени, мохоспины) со своим простым поведением, модели врагов
// (волки, болотники) поверх их сущностей из valley-enemies.js и рои рунных мотыльков.
// Где кто живёт — src/world/creatures.ts (data/creatures.json), модели — npm run models creatures
// (art/models/creatures/*.glb: скелет, плавная привязка, анимации). Нет файлов моделей — существ не видно,
// враги остаются фигурами-заглушками.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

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
      const loop = gltf.animations.find((c) => c.name === name)?.userData?.loop ?? !['attack', 'hurt', 'death', 'hide'].includes(name);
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
const FALLBACK = { run: 'walk', alert: 'idle', graze: 'idle', hide: 'idle', hurt: 'idle' };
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
 * groundAt(x, z) — высота в координатах сцены, ax/az — сдвиг сцены, far — дальность видимости, м,
 * corpse — сколько секунд лежит павший враг (combat.json → ai.corpse).
 */
export function createCreatureView({ places, models, enemies, data, ax, az, groundAt, far, corpse = 20 }) {
  const group = new THREE.Group();
  group.name = 'creatures';
  const tmp = new THREE.Vector3();

  // ---------- мирные ----------
  const peaceful = [];
  for (const c of places.creatures) {
    const levels = models.species.get(c.species);
    if (!levels) continue;
    const inst = makeInstance(levels);
    inst.root.scale.setScalar(c.scale);
    const x = c.x - ax, z = c.z - az;
    inst.root.position.set(x, groundAt(x, z), z);
    inst.root.rotation.y = c.rot;
    group.add(inst.root);
    peaceful.push({
      c,
      inst,
      home: new THREE.Vector2(x, z),
      target: null,
      state: 'idle',
      until: Math.random() * 4,
      seed: Math.random(),
    });
  }

  // Поведение мирных: пасётся и стоит, переходит шагом к новому месту у дома; росолень замечает героя за 16 м
  // (поднимает голову), ближе 9 м — убегает; мохоспин героя не боится, но прячется, если тот прямо рядом.
  const SPEED = { deer: { walk: 1.1, run: 6.5 }, mossback: { walk: 0.35, run: 0.35 } };
  const IDLE = { deer: ['graze', 'graze', 'idle'], mossback: ['graze', 'idle', 'idle'] };
  function think(p, t, dt, hero) {
    const { c, inst } = p;
    const sp = SPEED[c.species] ?? SPEED.deer;
    const pos = inst.root.position;
    const toHero = hero ? Math.hypot(hero.x - pos.x, hero.z - pos.z) : Infinity;
    if (c.species === 'deer') {
      if (toHero < 9 && p.state !== 'flee') {
        p.state = 'flee';
        const a = Math.atan2(pos.x - hero.x, pos.z - hero.z) + (p.seed - 0.5);
        p.target = new THREE.Vector2(pos.x + Math.sin(a) * 30, pos.z + Math.cos(a) * 30);
        p.until = t + 6;
      } else if (toHero < 16 && (p.state === 'idle' || p.state === 'graze')) {
        p.state = 'alert';
        p.until = t + 2.5;
      }
    } else if (c.species === 'mossback' && toHero < 2.6 && p.state !== 'hide') {
      p.state = 'hide';
      p.until = t + 3;
      play(inst, 'hide', 0.2, true);
    }
    if (t > p.until) {
      if (p.state === 'flee') {
        // Убежал — новое место пастбища там, где остановился, не на прежнем.
        p.home.set(pos.x, pos.z);
      }
      if (p.state === 'walk' || p.state === 'flee' || p.state === 'hide' || p.state === 'alert' || Math.random() < 0.4) {
        p.state = IDLE[c.species][Math.floor(Math.random() * 3)];
        p.until = t + 4 + Math.random() * 6;
      } else {
        p.state = 'walk';
        const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 8;
        p.target = new THREE.Vector2(p.home.x + Math.sin(a) * r, p.home.y + Math.cos(a) * r);
        p.until = t + 15;
      }
    }
    const moving = p.state === 'walk' || p.state === 'flee';
    if (moving && p.target) {
      const dx = p.target.x - pos.x, dz = p.target.y - pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5) p.until = 0;
      else {
        const v = (p.state === 'flee' ? sp.run : sp.walk) * inst.root.scale.x * dt;
        const want = Math.atan2(dx, dz);
        let turn = want - inst.root.rotation.y;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        inst.root.rotation.y += turn * Math.min(1, dt * 3);
        pos.x += Math.sin(inst.root.rotation.y) * Math.min(v, d);
        pos.z += Math.cos(inst.root.rotation.y) * Math.min(v, d);
        pos.y = groundAt(pos.x, pos.z);
      }
    }
    if (p.state === 'alert' && hero) {
      const want = Math.atan2(hero.x - pos.x, hero.z - pos.z);
      let turn = want - inst.root.rotation.y;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      inst.root.rotation.y += turn * Math.min(1, dt * 2);
    }
    const clip = p.state === 'flee' ? 'run' : p.state === 'hide' ? 'hide' : p.state;
    if (clip !== 'hide') play(inst, clip);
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
    play(inst, speed > 3.2 ? 'run' : speed > 0.3 ? 'walk' : c.mode === 'chase' ? 'alert' : 'idle');
    // Вспышка от удара: оттенок сущности умножает цвет материала.
    for (const l of inst.lods) for (const m of l.mats) m.mat.color.copy(m.base).multiply(e.mat.color);
  }

  // ---------- мотыльки ----------
  const moths = [];
  let mothMesh = null;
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
    for (const w of places.swarms) {
      const cx = w.x - ax, cz = w.z - az;
      for (let k = 0; k < w.count; k++) {
        moths.push({ cx, cz, cy: w.y, r: w.radius * (0.35 + 0.65 * Math.random()), h: w.height[0] + Math.random() * (w.height[1] - w.height[0]), ph: Math.random() * Math.PI * 2, sp: 0.3 + Math.random() * 0.5, flap: Math.random() * 10, scatter: 0 });
      }
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  function updateMoths(t, dt, camera, hero) {
    if (!mothMesh) return;
    let any = false;
    moths.forEach((m, i) => {
      const far2 = (m.cx - camera.x) ** 2 + (m.cz - camera.z) ** 2;
      if (far2 > far * far) return mothMesh.setMatrixAt(i, hidden);
      any = true;
      // Герой ближе 3 м — рой разлетается шире и выше, потом возвращается.
      const near = hero ? Math.hypot(hero.x - m.cx, hero.z - m.cz) < m.r + 3 : false;
      m.scatter += ((near ? 1 : 0) - m.scatter) * Math.min(1, dt * (near ? 3 : 0.5));
      const a = m.ph + t * m.sp;
      const r = m.r * (1 + m.scatter * 1.2);
      const x = m.cx + Math.cos(a) * r, z = m.cz + Math.sin(a) * r;
      const y = m.cy + m.h + Math.sin(t * 1.3 + m.ph) * 0.35 + m.scatter * 2;
      q.setFromAxisAngle(up, -a);
      // Взмах крыльев: ширина по x то полная, то узкая (крылья сложены вверх).
      const flap = 0.25 + 0.75 * Math.abs(Math.cos(t * 11 + m.flap));
      const pulse = 1.4 + 0.25 * Math.sin(t * 2 + m.ph);
      s3.set(flap * pulse, pulse, pulse);
      tmp.set(x, y, z);
      m4.compose(tmp, q, s3);
      mothMesh.setMatrixAt(i, m4);
    });
    mothMesh.visible = any;
    mothMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group,
    modeled,
    /**
     * Каждый кадр: t, dt — секунды; camera — позиция камеры, hero — позиция героя (сцены) или null.
     * Анимация идёт только у тех, кто ближе far: остальные стоят и не рисуются.
     */
    update(t, dt, camera, hero) {
      for (const p of peaceful) {
        const lvl = pickLevel(p.inst, p.inst.root.position.distanceTo(camera), far);
        if (lvl < 0) continue;
        think(p, t, dt, hero);
        p.inst.lods[lvl].mixer.update(dt);
      }
      for (const f of foes) {
        const hide = f.e.core.mode === 'dead' && t - f.e.core.deadAt > corpse;
        const lvl = hide ? pickLevel(f.inst, Infinity, far) : pickLevel(f.inst, f.e.group.position.distanceTo(camera), far);
        steerFoe(f, t, dt);
        if (lvl >= 0) f.inst.lods[lvl].mixer.update(dt);
      }
      updateMoths(t, dt, camera, hero);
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
