// 3D-сцена песочницы: серые манекены на поверхностях с метками.
// Визуал собирается из CastResult.visual: цвет — от энергии, геометрия — от формы, движение — от действия.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeHumanoid, makeMannequin, partsGeometry, UNIT_GEOMETRY } from './models.js';
import { applyPose, createPose, equip, setSword } from './equipment.js';
import { createRage } from './rage.js';
import { placeLabel } from './labels.js';
import { addState } from './world/status.js';
import { createAllies, specFromFallen } from './world/allies.js';

// Поверхности под манекенами: те же метки, что у рун. Новая поверхность — одна строка.
const SURFACES = [
  { id: 'grass',   name: 'Трава',     tags: ['flammable', 'organic'],          color: 0x3f7d3a },
  { id: 'puddle',  name: 'Лужа',      tags: ['wet', 'liquid', 'conductive'],   color: 0x2d6aa0 },
  { id: 'metal',   name: 'Железо',    tags: ['conductive', 'heavy'],           color: 0x8a9099 },
  { id: 'sand',    name: 'Песок',     tags: ['granular', 'dry'],               color: 0xc8b27a },
  { id: 'oil',     name: 'Масло',     tags: ['flammable', 'liquid'],           color: 0x3a2f22 },
  { id: 'crystal', name: 'Кристаллы', tags: ['focus', 'brittle'],              color: 0x7fc8dc },
];

// Цвет вспышки реакции по её fx.
/** Подпись над магом: что сделала защита (src/world/defense.ts → DefenseOutcome). */
const DEFENSE_TEXT = {
  dodged: ['увернулся', '#6fe07a'],
  parried: ['парировал!', '#ffe680'],
  blocked: ['блок', '#9fb8ff'],
  broken: ['защита пробита', '#ff8a5a'],
};
const FX_COLOR = {
  'fire-spread': 0xff7a2a, 'steam-cloud': 0xf0f4f8, 'flash-burst': 0xffe680, 'glow-drip': 0xff4a1a,
  'ice-crust': 0xd8f4ff, 'frost-crack': 0x9fe0ff, 'arc-field': 0xb48cff, 'chain-arc': 0xc9a7ff,
  'dust-swirl': 0xd9c08a, 'vines': 0x4fc05a, 'light-motes': 0xfff2a8, 'rubble': 0x8a6a4a,
  'prism-flare': 0xff9ad5, 'lens-beam': 0x8af0ff,
};

// Небо и туман в долине; солнце ставится относительно мага, чтобы тени были рядом с ним.
const SKY = 0x9cc3e6;
const SUN_OFFSET = new THREE.Vector3(8, 16, 10);
const PLAYER_HOME = new THREE.Vector3(0, 0, 7);
const ALLY_HOME = new THREE.Vector3(-2.6, 0, 8);
const CAMERA_OFFSET = new THREE.Vector3(0, 13, 17);
const WEAK_COLOR = '#b8a6ff';
// Камера от 3-го и 1-го лица.
const WALK_SPEED = 5;
const WORLD_EDGE = 35;
const EYE_HEIGHT = 1.8;
// «Вперёд»: дальность полёта и насколько близко к линии прицела должен стоять манекен.
const FORWARD_RANGE = 30;
const FORWARD_HIT_RADIUS = 0.8;
// Автонаводка в режимах от лица: манекен ближе всех к прицелу в пределах угла.
const AUTO_LOCK_ANGLE = 0.35;
const STATE_SECONDS = 6;
// Подписи временных состояний (метки, которые добавляют реакции).
const STATE_NAMES = {
  burning: '🔥 горит', obscured: 'в пару', molten: 'раскалён', stuck: '❄ вмёрз', slippery: 'скользко',
  stunned: '⚡ оглушён', blinded: 'ослеплён', rooted: 'опутан', knocked_down: 'сбит с ног',
  slowed: 'замедлен', hasted: 'ускорен', shielded: '🛡 щит', charmed: '✦ за вас', timestopped: '⏸ время стоит', poisoned: '☠ отравлен', antimagic: '⊘ антимагия',
};
/** Дальше этого (м) подписи врагов скрыты. */
const ENEMY_LABEL_DISTANCE = 45;
const CAT_COLOR = {
  energy: '#ff7a45', object: '#9fb3c8', form: '#7fb8ff', amplifier: '#4fd1c5',
  action: '#d58cff', condition: '#ff8fb1', target: '#f0b85a',
};

/**
 * @param world долина из valley.js (loadValley) или null — тогда серый полигон на плоской земле.
 *   В долине полигон с манекенами стоит на ровной тренировочной площадке (её высота = 0),
 *   а маг может уйти в любую точку области: ходьба по рельефу, заклинания берут метки земли.
 */
/** WebGL работает без видеокарты: SwiftShader, llvmpipe, Microsoft Basic Render Driver (WARP). */
function isSoftwareRenderer(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|basic render|software|warp/i.test(name);
}

/**
 * ?stats в адресе — счётчик для замеров скорости (docs/world/performance.md): кадров в секунду,
 * вызовов отрисовки и треугольников за кадр (вместе с картой теней). window.sandbox.measure(n)
 * рисует n кадров подряд и возвращает среднее время кадра в мс — так можно мерить даже во вкладке,
 * которой браузер не даёт анимацию.
 */
function showStats(renderer, scene, camera, container, world) {
  const el = document.createElement('div');
  el.className = 'perf-hud';
  container.parentElement.appendChild(el);
  let frames = 0;
  let since = performance.now();
  const render = renderer.render.bind(renderer);
  renderer.render = (s, c) => {
    render(s, c);
    frames++;
    const now = performance.now();
    if (now - since < 500) return;
    const { calls, triangles } = renderer.info.render;
    el.textContent = `${Math.round((frames * 1000) / (now - since))} к/с · ${calls} вызовов · ${(triangles / 1000).toFixed(0)} тыс. треуг.`;
    frames = 0;
    since = now;
  };
  window.sandbox = {
    renderer,
    scene,
    camera,
    /** Долина (или null): в консоли можно посмотреть мир магии — sandbox.world.magic.active.size и т. п. */
    world,
    measure(n = 20) {
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        render(scene, camera);
        // Прочитать пиксель — единственный надёжный способ дождаться, пока видеокарта дорисует
        // (gl.finish на программном рендере возвращается раньше).
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      }
      return { ms: (performance.now() - t0) / n, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
  };
}

export function createScene(container, labelsEl, { onSelect, onStrike, onCast, onCombat, tagLabel = (t) => t, crosshair, world = null, defense = null, warrior = null, summonRules = { limit: 3 } }) {
  // Качество — из data/render.json (в долине); серому полигону хватает значений по умолчанию.
  const quality = world?.render ?? {
    maxPixelRatio: 1.5,
    fog: { near: 30, far: 70 },
    shadow: { mapSize: 2048, radius: 25 },
    software: { maxPixelRatio: 1, shadows: false },
  };
  const pixelRatio = Math.min(devicePixelRatio, quality.maxPixelRatio);
  // Сглаживание (MSAA) — только на обычных экранах: на ретине пикселей и так много, а MSAA умножает их работу.
  // high-performance — ноутбук с двумя видеокартами отдаст вкладке мощную.
  const renderer = new THREE.WebGLRenderer({ antialias: devicePixelRatio < 1.5, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);
  // Браузер без видеокарты (нет драйвера, GPU в чёрном списке) рисует процессором — в разы медленнее.
  // Тогда снижаем качество по render.json → software и честно пишем об этом в углу сцены.
  if (quality.software && isSoftwareRenderer(renderer)) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, quality.software.maxPixelRatio));
    renderer.shadowMap.enabled = quality.software.shadows;
    if (quality.software.reflection === false && quality.water?.reflection) quality.water.reflection.enabled = false;
    const note = document.createElement('div');
    note.className = 'perf-hud software';
    note.textContent = 'рисует процессор — тени выключены (см. docs/world/performance.md)';
    container.parentElement.appendChild(note);
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(world ? SKY : 0x0f1117);
  scene.fog = new THREE.Fog(world ? SKY : 0x0f1117, quality.fog.near, quality.fog.far);

  // Дальше тумана всё равно ничего не видно — туда и не рисуем.
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, quality.fog.far + 10);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 0.5);
  camera.position.copy(controls.target).add(CAMERA_OFFSET);
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 8;
  controls.maxDistance = world ? 160 : 45;
  controls.enableDamping = true;

  scene.add(world ? new THREE.HemisphereLight(0xe3eeff, 0x5a5040, 1.1) : new THREE.HemisphereLight(0xbcc8ff, 0x20242e, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, world ? 2 : 1.6);
  sun.position.copy(SUN_OFFSET);
  sun.castShadow = true;
  // Тени — в квадрате 2·radius метров вокруг мага (солнце ходит за ним). Чем меньше квадрат и карта,
  // тем дешевле: в тень рисуются только объекты внутри квадрата.
  const { mapSize, radius } = quality.shadow;
  sun.shadow.mapSize.set(mapSize, mapSize);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius });
  scene.add(sun, sun.target);

  // Земля: рельеф долины или плоский полигон с сеткой.
  let ground = null; // плоскость полигона; в долине землю под кликом ищет world.rayGround
  if (world) world.attach(scene, labelsEl);
  else {
    ground = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'ground';
    scene.add(ground);
    const grid = new THREE.GridHelper(80, 40, 0x3a4152, 0x313745);
    grid.position.y = 0.01;
    scene.add(grid);
  }
  /** Верх под точкой: вода, если есть, иначе земля. Без долины — плоскость y = 0. */
  const topY = (x, z) => (world ? world.topAt(x, z) : 0);
  /** Точка на земле (или на воде) под pos, приподнятая на dy. */
  const onGround = (pos, dy = 0) => new THREE.Vector3(pos.x, topY(pos.x, pos.z) + dy, pos.z);
  /** Точка на dy выше pos — для подписей и эффектов над сущностью, где бы она ни стояла. */
  const above = (pos, dy) => new THREE.Vector3(pos.x, pos.y + dy, pos.z);

  // ---------- сущности ----------
  const entities = [];

  function makeLabel(entity) {
    const el = document.createElement('div');
    el.className = 'lbl';
    el.innerHTML = `<div class="name"></div><div class="surf"></div><div class="st"></div><div class="hp"><div></div></div>`;
    el.querySelector('.name').textContent = entity.name;
    el.querySelector('.surf').textContent = entity.surfaceName ?? '';
    el._st = el.querySelector('.st'); // строка состояний обновляется в цикле — не ищем её каждый кадр
    el._stText = '';
    labelsEl.appendChild(el);
    return el;
  }

  function addEntity({ kind, name, pos, color, surface }) {
    // Люди — гуманоиды на шарнирах, противники — тренировочные манекены.
    const model = kind === 'dummy' ? makeMannequin() : makeHumanoid(color);
    const { group, mat } = model;
    group.position.copy(pos);
    scene.add(group);
    let patch = null;
    if (surface) {
      patch = new THREE.Mesh(
        new THREE.CircleGeometry(2.1, 40),
        new THREE.MeshStandardMaterial({ color: surface.color, roughness: surface.id === 'oil' || surface.id === 'puddle' ? 0.2 : 0.9, metalness: surface.id === 'metal' ? 0.6 : 0 }),
      );
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(pos.x, 0.02, pos.z);
      patch.receiveShadow = true;
      scene.add(patch);
      if (surface.id === 'crystal') {
        for (let i = 0; i < 6; i++) {
          const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.35 + Math.random() * 0.3), new THREE.MeshStandardMaterial({ color: 0xa8e6f5, roughness: 0.1, metalness: 0.2 }));
          const a = (i / 6) * Math.PI * 2;
          c.position.set(pos.x + Math.cos(a) * 1.5, 0.35, pos.z + Math.sin(a) * 1.5);
          c.scale.y = 1.8;
          c.castShadow = true;
          scene.add(c);
        }
      }
    }
    const e = {
      kind, name, group, mat, patch,
      rig: kind === 'dummy' ? null : model,
      /** Временные состояния из реакций: метка → время окончания. Участвуют в условиях. */
      states: new Map(),
      lastEmber: 0,
      baseColor: mat.color.clone(),
      surfaceBase: surface ? new THREE.Color(surface.color) : null,
      home: pos.clone(),
      tags: surface ? surface.tags : kind === 'player' || kind === 'ally' ? ['organic', 'living'] : [],
      surfaceName: surface ? surface.name : kind === 'player' ? 'вы' : 'союзник',
      surfaceTags: surface ? `${surface.name} · ${surface.tags.join(', ')}` : null,
      hp: 100,
      maxHp: 100,
    };
    e.label = makeLabel(e);
    group.traverse((o) => (o.userData.entity = e));
    if (patch) patch.userData.entity = e;
    entities.push(e);
    return e;
  }

  const player = addEntity({ kind: 'player', name: 'Маг', pos: PLAYER_HOME, color: 0x4d7cff });
  // Ярость воина (warrior.json → inner.look): видна, пока горит усиление (setRage из app.js).
  const rage = warrior?.inner?.look ? createRage(warrior.inner.look) : null;
  if (rage) player.group.add(rage.group);
  const ally = addEntity({ kind: 'ally', name: 'Союзник', pos: ALLY_HOME, color: 0x3fae6a });
  const dummies = SURFACES.map((s, i) => {
    const x = -12.5 + i * 5;
    const z = -3 - Math.cos(((i - 2.5) / 3) * Math.PI * 0.5) * 2;
    return addEntity({ kind: 'dummy', name: `Манекен ${i + 1}`, pos: new THREE.Vector3(x, 0, z), color: 0x9aa0ab, surface: s });
  });

  // ---------- враги долины (data/combat.json) ----------
  // ИИ, здоровье и состояния — в бою (src/world/combat.ts); сущность врага — та, что рисует
  // valley-enemies.js. Здесь она становится целью, как манекен: в неё целятся, бьют, на ней реакции.
  const combat = world?.combat ?? null;
  const stateDefs = combat?.data.states ?? null;
  const enemyOf = new Map(); // ядро врага → сущность
  /** Точка сцены → координаты области [x, z] (в них считает бой). */
  const areaOf = (p) => world.toArea(p.x, p.z);
  const enemies = world ? world.enemyView.entities.map(addEnemy) : [];
  // ---------- мирные существа долины (src/world/fauna.ts) ----------
  // Росолени и мохоспины — тоже цели: урон считает ядро (fauna.hurt: мохоспин в панцире почти неуязвим),
  // павший роняет добычу (src/world/loot.ts), герой подбирает её, проходя рядом.
  const wild = world?.wild ?? null;
  const animalOf = new Map(); // существо ядра → сущность
  const animals = wild ? wild.animals.map(addAnimal) : [];
  /** Все, по кому бьют заклинания и меч: манекены, враги и мирные. */
  const foes = [...dummies, ...enemies, ...animals];
  /** Можно ли попасть: враг жив и не прячется под водой, существо живо. */
  const canHit = (e) => (e.animal ? e.animal.mode !== 'dead' : !e.core || (e.core.mode !== 'dead' && e.core.surfaced));
  /** Враг или существо долины (у них подписи прячутся вдали). */
  const wildling = (e) => !!(e.core || e.animal);

  function addAnimal({ animal: a, group, name }) {
    const e = {
      kind: 'animal',
      name,
      animal: a,
      group,
      mat: { color: new THREE.Color(1, 1, 1) },
      states: a.states, // общие с ядром: горит — ядро считает урон и бегство
      tags: a.tags,
      lastEmber: 0,
      baseColor: new THREE.Color(1, 1, 1),
      surfaceName: a.tags.map(tagLabel).join(', '),
      surfaceTags: `${name} · ${a.tags.map(tagLabel).join(', ')}`,
    };
    Object.defineProperty(e, 'hp', { get: () => a.hp });
    Object.defineProperty(e, 'maxHp', { get: () => a.maxHp });
    group.traverse((o) => (o.userData.entity = e));
    e.label = makeLabel(e);
    e.label.classList.add('enemy');
    animalOf.set(a, e);
    entities.push(e);
    return e;
  }

  /** Сколько раз пал каждый враг (номер броска добычи: каждый раз своя). */
  const enemyDeaths = new Map();
  /** Павший роняет добычу по своей таблице (loot.json): враг — по виду, существо — по behavior.loot. */
  function dropLoot(table, key, n, x, z) {
    if (!wild?.loot) return;
    wild.loot.drop(table, key, n, x, z, now());
  }

  /** События существ и добычи (valley.js → wild.drain). */
  function handleWild(events) {
    for (const ev of events) {
      const e = ev.animal ? animalOf.get(ev.animal) : null;
      const at = e?.group.position;
      switch (ev.type) {
        case 'hurt':
          if (e) particles(chest(at), 0xff5a5a, { n: 10, speed: 2.5 });
          break;
        case 'dot':
          if (e) floatText(above(at, 2), `−${ev.amount}`, '#ff8a5a', true);
          break;
        case 'hide':
          if (e) floatText(above(at, 1.8), 'в панцирь', '#8fc98a', true);
          break;
        case 'die':
          if (e) {
            floatText(above(at, 2.2), ev.by === 'predator' ? 'добыча волков' : 'повержен', '#ff6b6b', true);
            if (selected === e) autoLockOff();
          }
          dropLoot(ev.loot, ev.animal.id, ev.animal.deaths - 1, ev.animal.x, ev.animal.z);
          break;
        case 'pickup': {
          const name = wild.loot.nameOf(ev.drop.item);
          floatText(above(player.group.position, 2.6), `+${ev.taken} ${name}`, '#ffd84a', true);
          onCombat?.({ type: 'loot', item: ev.drop.item, name, taken: ev.taken, total: wild.loot.bag.get(ev.drop.item) ?? 0 });
          break;
        }
        case 'full':
          onCombat?.({ type: 'lootFull', item: ev.drop.item, name: wild.loot.nameOf(ev.drop.item) });
          break;
      }
    }
  }

  function addEnemy(e) {
    const c = e.core;
    Object.assign(e, {
      kind: 'enemy',
      name: c.type.name,
      states: c.states, // общие с боем: состояние из реакции сразу видит ИИ
      tags: c.tags,
      lastEmber: 0,
      baseColor: new THREE.Color(1, 1, 1),
      surfaceName: c.tags.map(tagLabel).join(', '),
      surfaceTags: `${c.type.name} · ${c.tags.map(tagLabel).join(', ')}`,
    });
    Object.defineProperty(e, 'hp', { get: () => c.hp, set: (v) => (c.hp = v) });
    Object.defineProperty(e, 'maxHp', { get: () => c.maxHp });
    e.label = makeLabel(e);
    e.label.classList.add('enemy');
    enemyOf.set(c, e);
    entities.push(e);
    return e;
  }

  // ---------- призванные существа (явление «Призвать», src/world/allies.ts) ----------
  // Существо — фигура цвета вещества: тяжёлое и твёрдое — глыба-голем на земле, лёгкое — парящий дух.
  // Ходит и выбирает цель ИИ союзника (в координатах сцены), урон и реакции — здесь, как у меча.
  // Враги долины видят существ как приманку: позиции уходят в бой в координатах области (decoys).
  const [offX, offZ] = world ? world.toArea(0, 0) : [0, 0];
  const allies = createAllies(summonRules.limit, world ? (ax, az, bx, bz) => world.canStep({ x: ax, z: az }, { x: bx, z: bz }) : null);
  const summonOf = new Map(); // id существа → сущность сцены
  const allyTargets = []; // цели для ИИ — переиспользуется каждый кадр
  const decoys = []; // приманки для врагов — переиспользуется каждый кадр
  let summonReact = null; // реакции меток (kit.react) — приходят с кастом
  /** Павшие существа (для воскрешения): спека, где и когда пали. Враги — в бою (core.deadAt). */
  const fallenSummons = [];

  function makeSummonModel(s, color, parts = null) {
    // Двойник — полупрозрачная копия мага.
    if (s.illusion) {
      const h = makeHumanoid(0x4d7cff);
      h.group.traverse((o) => {
        if (!o.material) return;
        o.material.transparent = true;
        o.material.opacity = 0.55;
      });
      return { group: h.group, mat: h.mat, golem: true };
    }
    // Дух павшего — его же фигура, призрачная.
    if (parts) {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, transparent: true, opacity: 0.6, roughness: 0.6 });
      group.add(new THREE.Mesh(partsGeometry(parts, (shape) => UNIT_GEOMETRY[shape]()), mat));
      return { group, mat, golem: true };
    }
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.6 });
    const add = (geo, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      group.add(m);
      return m;
    };
    const golem = s.tags.includes('heavy') || s.tags.includes('solid');
    if (golem) {
      add(new THREE.BoxGeometry(1.1, 1.2, 0.7), 0, 1.25, 0);
      add(new THREE.BoxGeometry(0.6, 0.5, 0.55), 0, 2.1, 0);
      add(new THREE.BoxGeometry(0.35, 1.1, 0.35), -0.8, 1.1, 0);
      add(new THREE.BoxGeometry(0.35, 1.1, 0.35), 0.8, 1.1, 0);
      add(new THREE.BoxGeometry(0.4, 0.7, 0.4), -0.3, 0.35, 0);
      add(new THREE.BoxGeometry(0.4, 0.7, 0.4), 0.3, 0.35, 0);
    } else {
      add(new THREE.SphereGeometry(0.5, 16, 12), 0, 1.6, 0);
      const tail = add(new THREE.ConeGeometry(0.42, 1.1, 12), 0, 0.85, 0);
      tail.rotation.x = Math.PI;
      mat.transparent = true;
      mat.opacity = 0.85;
    }
    return { group, mat, golem };
  }

  /** Заклинание с «Призвать» попало в точку at — там появляется существо. */
  function addSummon(s, at, color, parts = null) {
    const { ally, events } = allies.summon(s, at.x, at.z, now());
    handleAllies(events);
    const { group, mat, golem } = makeSummonModel(s, color, parts);
    group.position.copy(at);
    scene.add(group);
    const e = {
      kind: 'summon', name: s.name, group, mat, golem, ally,
      states: new Map(), tags: s.tags, lastEmber: 0, baseColor: mat.color.clone(),
      raised: !!parts,
      surfaceName: `призвано · ${Math.round(s.lasts)} с`,
      surfaceTags: `${s.name} · ${s.tags.map(tagLabel).join(', ')} · удар ${s.damage}`,
      decoy: { id: ally.id, x: 0, z: 0 },
    };
    Object.defineProperty(e, 'hp', { get: () => ally.hp, set: (v) => (ally.hp = v) });
    Object.defineProperty(e, 'maxHp', { get: () => ally.maxHp });
    e.label = makeLabel(e);
    e.label.classList.add('summon');
    e.surf = e.label.querySelector('.surf');
    entities.push(e);
    summonOf.set(ally.id, e);
    particles(above(at, 0.4), color, { n: 70, speed: 3, up: 4, spread: 1.2, life: 1.4 });
    floatText(above(at, 2.8), s.name, color, true);
    return e;
  }

  function removeSummon(e) {
    summonOf.delete(e.ally.id);
    entities.splice(entities.indexOf(e), 1);
    e.label.remove();
    scene.remove(e.group);
    e.group.traverse((o) => o.geometry?.dispose());
    e.mat.dispose();
  }

  /** Враг ударил существо (бой → decoy). */
  function hurtSummon(e, amount) {
    const taken = allies.hurt(e.ally.id, amount);
    if (taken > 0) {
      floatText(above(e.group.position, 2.4), `−${Math.round(taken * 10) / 10}`, '#ff8a5a', true);
      tint(e, 0xff5040, 0.2);
    }
  }

  function handleAllies(events) {
    for (const ev of events) {
      const e = summonOf.get(ev.ally.id);
      if (!e) continue;
      if (ev.type === 'windup') tint(e, 0xffffff, ev.ally.spec.windup);
      else if (ev.type === 'strike') {
        const f = ev.target.foe;
        if (!ev.hit || !f || !canHit(f)) continue;
        // Как удар мечом: метки существа реагируют с целью, вещество накладывает свои состояния.
        const found = summonReact ? summonReact(ev.ally.spec.tags, effectiveTags(f)) : [];
        const amount = Math.round((ev.damage + found.reduce((s, r) => s + r.powerBonus, 0)) * 10) / 10;
        for (const r of found) {
          r.adds.forEach((tag) => setState(f, tag));
          floatText(above(f.group.position, 3.1), `${r.name}!`, '#f0b85a', true);
        }
        for (const st of ev.ally.spec.applies) setState(f, st);
        particles(chest(f.group.position), e.baseColor, { n: 20, speed: 3 });
        floatText(above(f.group.position, 2.4), `−${amount}`, '#ff8a5a');
        setHp(f, f.hp - amount);
      } else if (ev.type === 'gone') {
        particles(above(e.group.position, 0.8), e.baseColor, { n: 50, speed: 2.5, up: 2, spread: 1, life: 1.2 });
        floatText(above(e.group.position, 2.6), ev.why === 'killed' ? (ev.ally.spec.illusion ? 'иллюзия развеяна' : 'повержено') : 'рассеялось', '#8b93a7', true);
        // Павшее существо можно поднять «Воскресить» (иллюзию и уже поднятого — нет).
        if (ev.why === 'killed' && !ev.ally.spec.illusion && !e.raised) {
          fallenSummons.push({ spec: ev.ally.spec, x: e.group.position.x, z: e.group.position.z, at: now(), color: e.baseColor.clone() });
          if (fallenSummons.length > 8) fallenSummons.shift();
        }
        removeSummon(e);
      }
    }
  }

  /** Шаг существ: цели — живые манекены и враги, приманки — врагам долины. Без новых объектов. */
  function updateAllies(t, dt) {
    allyTargets.length = 0;
    for (let i = 0; i < foes.length; i++) {
      const f = foes[i];
      const tg = (f._allyTarget ??= { id: `foe:${i}`, x: 0, z: 0, alive: true, foe: f });
      tg.x = f.group.position.x;
      tg.z = f.group.position.z;
      tg.alive = canHit(f) && f.hp > 0 && !f.core?.status.turned; // подчинённого не трогают
      allyTargets.push(tg);
    }
    const hp = player.group.position;
    allyHero.x = hp.x;
    allyHero.z = hp.z;
    handleAllies(allies.update(t, dt, allyHero, allyTargets));
    decoys.length = 0;
    for (const a of allies.list) {
      const e = summonOf.get(a.id);
      if (!e) continue;
      const y = world ? world.groundAt(a.x, a.z) : 0;
      e.group.position.set(a.x, y + (e.golem ? 0 : 0.4 + Math.sin(t * 3 + a.born) * 0.15), a.z);
      e.group.rotation.y = a.yaw;
      e.decoy.x = a.x + offX;
      e.decoy.z = a.z + offZ;
      decoys.push(e.decoy);
      // Сколько ещё живёт — в подписи, только когда сменилась секунда.
      const sec = Math.max(0, Math.ceil(a.until - t));
      if (e.sec !== sec) e.surf.textContent = `призвано · ${(e.sec = sec)} с`;
    }
  }
  const allyHero = { x: 0, z: 0 };

  // В долине здоровье и состояния мага — у героя боя: враги ранят его, огонь жжёт, смерть — экран.
  if (combat) {
    const hero = combat.hero;
    player.states = hero.states;
    player.tags = hero.tags;
    Object.defineProperty(player, 'hp', { get: () => hero.hp, set: (v) => (hero.hp = v) });
    Object.defineProperty(player, 'maxHp', { get: () => hero.maxHp });
  }

  // Снаряжение мага: гримуар в левой руке, меч в правой (setWeapon). Поза — каждый кадр из pose.
  const gear = equip(player.rig);
  const pose = createPose();
  const allyPose = createPose();
  const allyGear = { book: { setOpen() {} } };
  let weapon = null;
  let enchant = null;
  let enchantUntil = 0;
  let striking = false;
  let lastEmit = 0;

  let selected = dummies[0];
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 40), new THREE.MeshBasicMaterial({ color: 0xf0b85a, side: THREE.DoubleSide }));
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.05;
  scene.add(marker);
  const pointMarker = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.4, 24), new THREE.MeshBasicMaterial({ color: 0xf0b85a, side: THREE.DoubleSide }));
  pointMarker.rotation.x = -Math.PI / 2;
  pointMarker.position.y = 0.05;
  pointMarker.visible = false;
  scene.add(pointMarker);
  let point = null;

  function select(e) {
    selected = e;
    point = null;
    pointMarker.visible = false;
    onSelect?.(e);
  }

  // ---------- выбор кликом ----------
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (ev) => (downAt = [ev.clientX, ev.clientY]));
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    // Проверяем только то, во что можно кликнуть: сущности, видимые объекты и землю. Раньше луч
    // проходил по всей сцене, включая полмиллиона треугольников рельефа, — клик подвисал.
    const targets = [
      ...entities.flatMap((e) => (e.kind === 'enemy' || (e.kind === 'animal' && !e.group.visible) ? [] : e.patch ? [e.group, e.patch] : [e.group])),
      ...(world ? [...world.pickableProps(), ...world.enemyView.meshes] : [ground]),
    ];
    // Враги бегают: общая сфера их меша устаревает — пусть луч пересчитает её (врагов единицы).
    if (world) for (const m of world.enemyView.meshes) m.boundingSphere = null;
    let hit = ray.intersectObjects(targets, true)[0] ?? null;
    const foe = hit?.object?.userData.entities ? world.enemyView.entityOf(hit.object, hit.instanceId) : null;
    if (foe) {
      if (canHit(foe)) select(foe);
      return;
    }
    if (world) {
      const p = world.rayGround(ray.ray.origin, ray.ray.direction, camera.far);
      const d = p ? p.distanceTo(ray.ray.origin) : Infinity;
      if (d < (hit?.distance ?? Infinity)) hit = { object: null, point: p, onGround: true };
    }
    if (!hit) return;
    if (hit.object?.userData.entity?.kind === 'dummy') select(hit.object.userData.entity);
    else if (hit.object?.userData.entity?.kind === 'animal') {
      if (canHit(hit.object.userData.entity)) select(hit.object.userData.entity);
    }
    else if (hit.onGround || (ground && hit.object === ground) || hit.object?.userData.props) {
      // Клик по дереву или дому — точка у его основания: заклинание попадёт в сам объект.
      point = (hit.object?.userData.props && world.propBase(hit.object, hit.instanceId)) || onGround(hit.point);
      pointMarker.position.set(point.x, point.y + 0.05, point.z);
      pointMarker.visible = true;
      onSelect?.(null, point);
    }
  });

  // ---------- анимации ----------
  const tweens = [];
  const now = () => performance.now() / 1000;
  function tween(dur, fn) {
    return new Promise((resolve) => tweens.push({ t0: now(), dur, fn, resolve }));
  }
  const wait = (s) => tween(s, () => {});
  const ease = (k) => 1 - (1 - k) ** 3;

  function temp(mesh, dur, fn) {
    scene.add(mesh);
    return tween(dur, (k) => fn(k, mesh)).then(() => {
      scene.remove(mesh);
      mesh.geometry?.dispose();
      mesh.material?.dispose();
    });
  }

  function glowMat(color, opacity = 0.9) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  function particles(pos, color, { n = 40, speed = 4, life = 0.9, size = 0.18, up = 1, spread = 1 } = {}) {
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(n * 3);
    const vel = [];
    for (let i = 0; i < n; i++) {
      arr.set([pos.x, pos.y, pos.z], i * 3);
      vel.push(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * up, (Math.random() - 0.5) * spread).normalize().multiplyScalar(speed * (0.4 + Math.random())));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    let last = 0;
    return temp(pts, life, (k) => {
      const dt = (k - last) * life;
      last = k;
      const p = geo.attributes.position;
      for (let i = 0; i < n; i++) {
        vel[i].y -= 6 * dt;
        p.setXYZ(i, p.getX(i) + vel[i].x * dt, p.getY(i) + vel[i].y * dt, p.getZ(i) + vel[i].z * dt);
      }
      p.needsUpdate = true;
      pts.material.opacity = 1 - k;
    });
  }

  function lightning(from, to, color) {
    const pts = [];
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      const p = from.clone().lerp(to, i / segs);
      if (i > 0 && i < segs) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8));
      pts.push(p);
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true }));
    return temp(line, 0.45, (k, m) => (m.material.opacity = 1 - k));
  }

  function tint(e, color, dur) {
    const c = new THREE.Color(color);
    return tween(dur, (k) => {
      const f = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      e.mat.color.copy(e.baseColor).lerp(c, Math.max(0, f));
    });
  }

  function tintSurface(e, color, dur) {
    if (!e.patch) return Promise.resolve();
    const c = new THREE.Color(color);
    return tween(dur, (k) => {
      const flicker = 0.75 + Math.sin(k * 40) * 0.25;
      const f = (k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9) * flicker;
      e.patch.material.color.copy(e.surfaceBase).lerp(c, Math.max(0, f));
    });
  }

  // ---------- подписи и всплывающий текст ----------
  const floats = [];
  function floatText(pos, text, color = '#fff', small = false) {
    const el = document.createElement('div');
    el.className = 'float' + (small ? ' small' : '');
    el.textContent = text;
    el.style.color = color;
    labelsEl.appendChild(el);
    floats.push({ el, pos: pos.clone(), t0: now(), life: 1.4 });
  }

  function setHp(e, hp) {
    if (e.animal) {
      // Существо: урон считает ядро (панцирь, щит), лечение — просто здоровье.
      const a = e.animal;
      if (a.mode === 'dead') return;
      if (hp < a.hp) handleWild(wild.fauna.hurt(a, a.hp - hp, ...areaOf(player.group.position), now()));
      else a.hp = Math.min(a.maxHp, hp);
      return;
    }
    if (e.core?.mode === 'dead') return; // повержен — до возрождения лагеря
    const before = e.hp;
    e.hp = Math.max(0, Math.min(e.maxHp, hp));
    e.label.querySelector('.hp > div').style.width = `${(e.hp / e.maxHp) * 100}%`;
    // Ранили врага — он и соседи по лагерю бросаются на мага, даже если не видели его.
    if (e.core && e.hp < before) handleCombat(combat.enemies.provoke(e.core));
    if (e.hp <= 0 && e.kind === 'dummy') {
      floatText(above(e.group.position, 2.6), 'повержен', '#ff6b6b', true);
      tween(0.4, (k) => (e.group.rotation.x = -ease(k) * Math.PI / 2))
        .then(() => wait(1.2))
        .then(() => {
          e.group.rotation.x = 0;
          setHp(e, e.maxHp);
        });
    }
  }

  // ---------- бой: что показать из событий боя ----------
  const heroAlive = () => !combat || combat.hero.alive;
  // defense — выносливость и защита героя (src/world/defense.ts), warrior — data/warrior.json; даёт app.js.
  /** Почему маг сейчас не может колдовать и бить ('' — может). */
  function heroBlocked() {
    if (!combat) return '';
    if (!combat.hero.alive) return 'Маг повержен';
    if (!combat.hero.status.act) return 'Маг оглушён или сбит с ног';
    return '';
  }

  /** Отбросить мага на meters от точки области (fx, fz) — полуметровыми шагами по правилам шага. */
  function knockHero(fx, fz, meters) {
    const [px, pz] = areaOf(player.group.position);
    const d = Math.hypot(px - fx, pz - fz) || 1;
    const dir = new THREE.Vector3(((px - fx) / d) * Math.sign(meters), 0, ((pz - fz) / d) * Math.sign(meters));
    for (let i = 0; i < Math.round(Math.abs(meters) / 0.5); i++) walkOnTerrain(dir.clone().multiplyScalar(0.5));
  }

  function handleCombat(events) {
    for (const ev of events) {
      const foe = ev.enemy ? enemyOf.get(ev.enemy) : null;
      const at = foe?.group.position;
      switch (ev.type) {
        case 'notice':
          floatText(above(at, 2.6), '!', '#ffd84a');
          break;
        case 'windup':
          // Удар — враг вспыхивает красным на время замаха; каст — цепочку видно над головой (в подписи).
          if (ev.enemy.action?.kind === 'attack') tint(foe, 0xff5040, ev.enemy.type.attack.windup);
          break;
        case 'attack': {
          const victim = ev.decoy ? summonOf.get(ev.decoy) : null;
          const foeHit = ev.victim ? enemyOf.get(ev.victim) : null; // враг ударил врага (подчинение)
          if (!ev.hit) floatText(above(at, 2.4), 'мимо', '#8b93a7', true);
          else if (foeHit) {
            particles(chest(foeHit.group.position), 0xff5a5a, { n: 14, speed: 3 });
            floatText(above(foeHit.group.position, 2.4), `−${ev.damage}`, '#c9a7ff', true);
          } else if (victim) hurtSummon(victim, ev.damage);
          else if (!ev.decoy) particles(chest(player.group.position), 0xff5a5a, { n: 18, speed: 3 });
          break;
        }
        case 'cast': {
          const s = ev.spell;
          if (ev.victim && s.aim !== 'self') {
            const foeHit = enemyOf.get(ev.victim);
            if (foeHit) playForm(s.result.visual, chest(at), ev.hit ? chest(foeHit.group.position) : onGround(world.toLocal([ev.toX, ev.toZ]), 1.2));
            break;
          }
          if (ev.decoy && s.aim !== 'self') {
            // Враг-маг колдует в существо.
            const victim = summonOf.get(ev.decoy);
            if (victim) {
              playForm(s.result.visual, chest(at), ev.hit ? chest(victim.group.position) : onGround(world.toLocal([ev.toX, ev.toZ]), 1.2));
              if (ev.hit && !s.support) hurtSummon(victim, s.power);
            }
            break;
          }
          if (s.aim === 'self') {
            particles(above(at, 0.3), new THREE.Color(s.result.visual.color), { n: 40, speed: 2.5, up: 4, spread: 0.4, life: 1.3 });
            if (s.support) floatText(above(at, 2.4), `+${s.power}`, '#ffd84a');
            break;
          }
          const to = ev.hit ? chest(player.group.position) : onGround(world.toLocal([ev.toX, ev.toZ]), 1.2);
          playForm(s.result.visual, chest(at), to);
          if (!ev.hit) floatText(above(player.group.position, 2.8), 'увернулся', '#6fe07a', true);
          break;
        }
        case 'turned':
          floatText(above(at, 3), ev.on ? 'на вашей стороне' : 'очнулся!', ev.on ? '#c9a7ff' : '#ff6b6b', true);
          tint(foe, ev.on ? 0xc9a7ff : 0xff5040, 0.8);
          break;
        case 'interrupt':
          floatText(above(at, 2.6), 'сбит!', '#6fe07a', true);
          break;
        case 'dot':
          floatText(above(foe ? at : player.group.position, 2.2), `−${ev.amount}`, '#ff8a5a', true);
          break;
        case 'die':
          if (foe) {
            floatText(above(at, 2.6), 'повержен', '#ff6b6b', true);
            if (selected === foe) autoLockOff();
            const n = enemyDeaths.get(ev.enemy.id) ?? 0;
            enemyDeaths.set(ev.enemy.id, n + 1);
            dropLoot(ev.enemy.type.id, ev.enemy.id, n, ev.enemy.x, ev.enemy.z);
          } else handleAllies(allies.clear()); // маг погиб — призванные рассеиваются
          break;
        case 'feed':
          if (ev.enemy.mode === 'feed' && foe) floatText(above(at, 2.2), 'ест', '#8b93a7', true);
          break;
        case 'heroHit':
          if (ev.amount > 0) floatText(above(player.group.position, 2.4), `−${Math.round(ev.amount * 10) / 10}`, '#ff5a5a');
          // Что сделала защита (src/world/defense.ts): рывок, парирование, блок, пробитая защита.
          if (ev.defense !== 'hit') floatText(above(player.group.position, 3.4), DEFENSE_TEXT[ev.defense][0], DEFENSE_TEXT[ev.defense][1], true);
          if (ev.defense === 'parried' && foe) particles(chest(at), 0xfff2a8, { n: 30, speed: 4 });
          for (const r of ev.reactions) floatText(above(player.group.position, 3.1), `${r}!`, '#f0b85a', true);
          if (ev.push) knockHero(ev.fromX, ev.fromZ, ev.push);
          break;
      }
      // Остальное (смерть мага, новая точка возрождения, каст врага, кто ранил) показывает app.js.
      onCombat?.(ev);
    }
  }
  /** Выбранный враг пал — цель переходит на ближайшего живого (в 40 м), иначе на манекен. */
  function autoLockOff() {
    const p = player.group.position;
    let best = null;
    let bestDist = 40;
    for (const d of foes) {
      if (!canHit(d)) continue;
      const dist = d.group.position.distanceTo(p);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    select(best ?? dummies[0]);
  }

  /** Возродить мага у последней значимой точки (после экрана смерти). */
  function respawnHero() {
    if (!combat || combat.hero.alive) return null;
    const p = combat.respawn();
    moveTo(world.standNear(p.pos)); // в обзоре камера едет вместе с магом
    if (view !== 'overview') updateCamera(1, true);
    return p;
  }

  // ---------- эффекты форм ----------
  // Заклинания вылетают из раскрытого гримуара.
  const bookPos = () => {
    player.group.updateMatrixWorld(true);
    return gear.book.group.localToWorld(new THREE.Vector3(0, 0, -0.08));
  };
  /** Случайная точка на клинке (для излучения). */
  const bladePoint = () => {
    player.group.updateMatrixWorld(true);
    const a = gear.sword.mid.getWorldPosition(new THREE.Vector3());
    const b = gear.sword.tip.getWorldPosition(new THREE.Vector3());
    return a.lerp(b, Math.random() * 1.6 - 0.4);
  };
  const chest = (pos) => pos.clone().add(new THREE.Vector3(0, 1.1, 0));

  async function playForm(v, from, to) {
    const color = new THREE.Color(v.color);
    const s = v.scale;
    const dir = to.clone().sub(from);
    switch (v.geometry) {
      case 'projectile':
      case 'sphere': {
        const big = v.geometry === 'sphere';
        const ball = new THREE.Mesh(new THREE.SphereGeometry((big ? 0.55 : 0.28) * s, 20, 14), glowMat(color));
        const light = new THREE.PointLight(color, 30, 8);
        ball.add(light);
        await temp(ball, big ? 0.9 : 0.45, (k, m) => {
          m.position.copy(from).lerp(to, k);
          if (big) m.position.y += Math.sin(k * Math.PI) * 2;
        });
        break;
      }
      case 'beam': {
        const len = dir.length();
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.12 * s, len, 12), glowMat(color));
        beam.position.copy(from).add(dir.clone().multiplyScalar(0.5));
        beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
        await temp(beam, 0.45, (k, m) => {
          m.material.opacity = 1 - k;
          m.scale.x = m.scale.z = 1 + k * 1.5;
        });
        break;
      }
      case 'cone': {
        const len = dir.length();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6 * s, len, 24, 1, true), glowMat(color, 0.35));
        cone.material.side = THREE.DoubleSide;
        cone.position.copy(from).add(dir.clone().multiplyScalar(0.5));
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize().negate());
        await temp(cone, 0.5, (k, m) => (m.material.opacity = 0.4 * (1 - k)));
        break;
      }
      case 'wall': {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.4 * s, 0.4), glowMat(color, 0.6));
        const base = onGround(to);
        wall.position.copy(base);
        wall.lookAt(player.group.position.x, base.y, player.group.position.z);
        temp(wall, 1.8, (k, m) => {
          m.position.y = base.y - 1.2 * s + ease(Math.min(1, k * 4)) * 2.4 * s;
          m.material.opacity = k > 0.7 ? 0.6 * (1 - (k - 0.7) / 0.3) : 0.6;
        });
        await wait(0.3);
        break;
      }
      case 'ring': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 8, 48), glowMat(color));
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(onGround(to, 0.3));
        await temp(ring, 0.6, (k, m) => {
          m.scale.setScalar(0.3 + ease(k) * 6 * s);
          m.material.opacity = 1 - k;
        });
        break;
      }
      case 'aura': {
        const aura = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glowMat(color, 0.3));
        aura.position.copy(onGround(to, 1));
        await temp(aura, 0.7, (k, m) => {
          m.scale.setScalar(0.5 + ease(k) * 6 * s);
          m.material.opacity = 0.35 * (1 - k);
        });
        break;
      }
      case 'glyph': {
        const glyph = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.2, 6), glowMat(color));
        glyph.material.side = THREE.DoubleSide;
        glyph.rotation.x = -Math.PI / 2;
        glyph.position.copy(onGround(to, 0.06));
        await temp(glyph, 0.9, (k, m) => {
          m.rotation.z = k * 3;
          m.material.opacity = 0.4 + Math.abs(Math.sin(k * 12)) * 0.6;
        });
        break;
      }
      default: {
        const burst = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), glowMat(color, 0.7));
        burst.position.copy(to);
        await temp(burst, 0.35, (k, m) => {
          m.scale.setScalar(0.2 + k * 1.6 * s);
          m.material.opacity = 0.7 * (1 - k);
        });
      }
    }
  }

  // ---------- движения действий (что происходит с целью) ----------
  async function playMotion(motion, e, color) {
    const g = e.group;
    const away = g.position.clone().sub(player.group.position).setY(0).normalize();
    const home = g.position.clone();
    switch (motion) {
      case 'push-out':
      case 'pull-in': {
        const d = away.multiplyScalar(motion === 'push-out' ? 2.2 : -2.2);
        return tween(1.1, (k) => g.position.copy(home).addScaledVector(d, Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4)));
      }
      case 'float-up':
        return tween(1.4, (k) => (g.position.y = home.y + Math.sin(k * Math.PI) * 2.2));
      case 'crystallize':
        return tint(e, 0xbfefff, 2.2);
      case 'flicker':
        particles(chest(g.position), 0xff7a2a, { n: 30, speed: 2, up: 3, spread: 0.6, life: 1.2 });
        return tint(e, 0xff6a2a, 1.4);
      case 'zigzag':
        lightning(above(g.position, 9), chest(g.position), color);
        return tween(0.5, (k) => (g.position.x = home.x + Math.sin(k * 60) * 0.12 * (1 - k)));
      case 'rise':
        return particles(above(g.position, 0.3), 0x8cff9a, { n: 40, speed: 2.5, up: 4, spread: 0.4, life: 1.3 });
      case 'wrap': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.07, 6, 32), glowMat(color));
        ring.rotation.x = Math.PI / 2;
        return temp(ring, 1.5, (k, m) => {
          m.position.copy(above(g.position, 0.3 + (k * 4 % 1) * 1.6));
          m.material.opacity = 1 - k;
        });
      }
      case 'blink': {
        // Телепорт-лайт из плана: обмен позициями с эффектом.
        const a = player.group.position.clone();
        particles(chest(a), color, { n: 50, speed: 3 });
        particles(chest(home), color, { n: 50, speed: 3 });
        player.group.position.copy(home);
        g.position.copy(a);
        if (e.core) combat.enemies.place(e.core, ...areaOf(a)); // враг правда переносится, а не только картинка
        return wait(0.2);
      }
      case 'expand':
        return tween(1.2, (k) => g.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.4));
      case 'burst':
        particles(chest(g.position), color, { n: 60, speed: 6 });
        return tween(0.4, (k) => (g.position.x = home.x + Math.sin(k * 70) * 0.2 * (1 - k)));
      case 'drag':
        return tween(1.6, (k) => (g.rotation.z = Math.sin(k * 6) * 0.12 * (1 - k)));
      case 'streak': {
        const side = new THREE.Vector3(-away.z, 0, away.x).multiplyScalar(1.5);
        return tween(0.5, (k) => g.position.copy(home).addScaledVector(side, Math.sin(k * Math.PI)));
      }
      case 'hold': {
        const shield = new THREE.Mesh(new THREE.SphereGeometry(1.4, 24, 16), glowMat(color, 0.25));
        return temp(shield, 2, (k, m) => {
          m.position.copy(above(g.position, 1));
          m.material.opacity = 0.3 * (1 - k * k);
        });
      }
      default:
        return Promise.resolve();
    }
  }

  // ---------- побочные эффекты ----------
  async function playBackfire(id, target) {
    const p = chest(player.group.position);
    switch (id) {
      case 'rune_scatter':
        for (const c of [0xff6a2a, 0x7fd6ff, 0xc9a7ff, 0x6fe07a]) particles(p, c, { n: 18, speed: 5 });
        return wait(0.6);
      case 'steam_burst':
        return particles(p, 0xf0f4f8, { n: 120, speed: 2.5, size: 0.5, up: 2, life: 2 });
      case 'wild_mutation': {
        const at = target?.group.position ?? player.group.position;
        for (let i = 0; i < 5; i++) {
          const m = new THREE.Group();
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.35), new THREE.MeshStandardMaterial({ color: 0xf2e8d0 }));
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd64545 }));
          stem.position.y = 0.17;
          cap.position.y = 0.33;
          m.add(stem, cap);
          m.position.copy(onGround(new THREE.Vector3(at.x + (Math.random() - 0.5) * 2, 0, at.z + (Math.random() - 0.5) * 2)));
          m.userData.mushroom = true;
          scene.add(m);
          tween(0.4, (k) => m.scale.setScalar(ease(k)));
        }
        return wait(0.4);
      }
      case 'static_jam':
        particles(p, 0xc9a7ff, { n: 40, speed: 3 });
        return tween(0.8, (k) => (player.group.position.x += Math.sin(k * 80) * 0.02));
      case 'overload':
        particles(bookPos(), 0xff3030, { n: 40, speed: 3 });
        return tint(player, 0xff5a2a, 1.2);
      case 'self_harm':
        return tint(player, 0xff3030, 1);
      case 'exhaustion':
        return tween(1.2, (k) => (player.group.scale.y = 1 - Math.sin(k * Math.PI) * 0.35));
      case 'enemy_buffed':
        if (target) {
          particles(chest(target.group.position), 0xffe680, { n: 40, speed: 2, up: 3 });
          return tint(target, 0xffd84a, 1.5);
        }
        return;
      case 'empty_echo': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 48), glowMat(0x8b93a7));
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(above(player.group.position, 1.2));
        return temp(ring, 0.8, (k, m) => {
          m.scale.setScalar(0.5 + k * 3);
          m.material.opacity = 1 - k;
        });
      }
      default:
        return particles(p, 0x8b93a7, { n: 30, speed: 2 });
    }
  }

  // ---------- состояния мира ----------
  /** Временное состояние на сущность. В долине длительность — combat.json → states, на полигоне — STATE_SECONDS. */
  function setState(e, tag, seconds) {
    if (stateDefs) addState(e.states, tag, now(), stateDefs, seconds);
    else e.states.set(tag, now() + (seconds ?? STATE_SECONDS));
  }
  function effectiveTags(e) {
    const t = now();
    return [...e.tags, ...[...e.states].filter(([, until]) => until > t).map(([tag]) => tag)];
  }

  // ---------- земля и объекты долины: магия меняет мир ----------
  /**
   * Заклинание ударило в землю или в объект на ней (дерево, заросли, дом): мир меняется по меткам
   * (src/world/effects.ts) — лес загорается, вода замерзает, заросли сгорают. Пятна и искры рисует
   * долина (web/valley-magic.js); здесь — вспышка реакции и подписи.
   */
  function playGround(result, center, report, harm) {
    const dir = center.clone().sub(player.group.position).setY(0);
    const hit = world.castAt(result, harm, center, dir, now());
    if (!hit) return;
    report.ground = { surface: hit.surface, tags: hit.tags, object: hit.object, changes: hit.changes };
    floatText(above(center, 1.8), hit.surface, '#cfd5e2', true);
    for (const r of hit.reactions) {
      report.worldReactions.push(r.id);
      particles(above(center, 0.3), FX_COLOR[r.fx] ?? 0xffffff, { n: 60, speed: 3, up: 2, spread: 2, life: 1.5 });
      floatText(above(center, 2.8), `${r.name}!`, '#f0b85a', true);
    }
    // Новое состояние места: «Горит», «Лёд»… — одной подписью на самое заметное изменение.
    const main = [...hit.changes].sort((a, b) => b.count - a.count)[0];
    if (main) floatText(above(center, 3.6), main.state, '#ffffff', true);
  }

  // ---------- анимация каста ----------
  function runeTexture(rune) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 88;
    const g = c.getContext('2d');
    const col = rune.color ?? CAT_COLOR[rune.category] ?? '#ffffff';
    g.fillStyle = 'rgba(15,17,23,0.85)';
    g.strokeStyle = col;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(4, 4, 248, 80, 18);
    g.fill();
    g.stroke();
    g.fillStyle = col;
    g.font = '600 34px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(rune.name.length > 12 ? rune.name.slice(0, 11) + '…' : rune.name, 128, 46);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function magicCircle(color, amplifiers) {
    const g = new THREE.Group();
    const mats = [];
    const add = (geo, col, opacity = 0.9) => {
      const m = glowMat(col, 0);
      m.side = THREE.DoubleSide;
      m.userData.max = opacity;
      mats.push(m);
      g.add(new THREE.Mesh(geo, m));
    };
    add(new THREE.RingGeometry(1.32, 1.42, 64), color);
    add(new THREE.RingGeometry(0.88, 0.93, 64), color, 0.7);
    // Гексаграмма из двух треугольников.
    for (const rot of [0, Math.PI]) {
      const pts = [0, 1, 2, 3].map((i) => {
        const a = rot + Math.PI / 2 + (i * Math.PI * 2) / 3;
        return new THREE.Vector3(Math.cos(a) * 1.3, Math.sin(a) * 1.3, 0);
      });
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending });
      m.userData.max = 0.8;
      mats.push(m);
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m));
    }
    // Усилители — внешние кольца: по одному на каждую ступень шкалы.
    // Бирюзовые — усиление, фиолетовые — ослабление.
    let ring = 0;
    for (const { level } of amplifiers) {
      const col = new THREE.Color(level > 0 ? CAT_COLOR.amplifier : WEAK_COLOR);
      for (let j = 0; j < Math.abs(level); j++, ring++) {
        add(new THREE.RingGeometry(1.62 + ring * 0.2, 1.67 + ring * 0.2, 64), col, level > 0 ? 0.8 : 0.5);
      }
    }
    g.rotation.x = -Math.PI / 2;
    g.userData.mats = mats;
    return g;
  }

  /**
   * Каст из гримуара: маг поднимает книгу, она раскрывается и страницы светятся цветом энергии,
   * под ногами — круг, руны цепочки по очереди вспыхивают вокруг и в конце втягиваются в книгу.
   * Длительность — castTime из ядра (усилители её меняют). aimAt = null — не поворачиваться.
   */
  async function playCasting(result, runes, aimAt) {
    const fail = !result.visual;
    const color = new THREE.Color(fail ? '#ff6b6b' : result.visual.color);
    const dur = Math.min(3, Math.max(0.3, result.castTime));
    castingNow = true;
    if (aimAt) turnTo(aimAt);

    const circle = magicCircle(color, fail ? [] : result.visual.amplifiers);
    circle.position.copy(above(player.group.position, 0.04));
    scene.add(circle);
    const light = new THREE.PointLight(color, 0, 6);
    scene.add(light);

    const n = Math.max(1, runes.length);
    const sprites = runes.map((rune, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: runeTexture(rune), transparent: true, opacity: 0, depthWrite: false }));
      sp.scale.set(1.05, 0.36, 1);
      sp.userData.angle = (i / n) * Math.PI * 2;
      sp.userData.appear = (i / n) * 0.65;
      scene.add(sp);
      return sp;
    });
    // От 1-го лица руны кружат перед магом, а не сквозь камеру.
    const first = view === 'first';
    const base = first
      ? player.group.position.clone().add(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(2.6))
      : player.group.position.clone();
    const orbit = first ? 0.9 : 1.5;
    const pages = gear.book.pageMat.emissive;

    await tween(dur, (k) => {
      const t = now();
      circle.rotation.z = t * 1.5;
      // Нестабильное заклинание видно в анимации (vision §9): круг дрожит, тем сильнее, чем ниже стабильность.
      const shake = result.visual?.unstable ?? 0;
      if (shake > 0) circle.position.x = player.group.position.x + Math.sin(t * 47) * 0.12 * shake;
      circle.scale.setScalar(0.6 + ease(Math.min(1, k * 2)) * 0.4);
      for (const m of circle.userData.mats) {
        const flicker = fail ? 0.5 + Math.abs(Math.sin(t * 25)) * 0.5 : 1;
        m.opacity = m.userData.max * Math.min(1, k * 3) * flicker;
      }
      // Книга: поднять (первые 30%), раскрыть, страницы разгораются.
      pose.cast = Math.min(1, k / 0.3);
      pose.bookOpen = Math.min(1, Math.max(0, (k - 0.15) / 0.3));
      pages.copy(color).multiplyScalar(Math.min(1, k * 1.5) * (fail ? Math.abs(Math.sin(t * 25)) : 1));
      light.position.copy(bookPos()).y += 0.3;
      light.intensity = k * 20;
      // Руны кружат вокруг мага и загораются по очереди.
      sprites.forEach((sp) => {
        const local = Math.max(0, (k - sp.userData.appear) / 0.2);
        const a = sp.userData.angle + t * 1.2;
        sp.position.set(base.x + Math.cos(a) * orbit, 1.6 + Math.sin(t * 3 + sp.userData.angle) * 0.12, base.z + Math.sin(a) * orbit);
        sp.material.opacity = Math.min(1, local);
        sp.scale.set(1.05 * (0.6 + Math.min(1, local) * 0.4), 0.36 * (0.6 + Math.min(1, local) * 0.4), 1);
      });
    });

    // Руны втягиваются в книгу (или разлетаются, если цепочка неверна).
    const into = bookPos();
    const starts = sprites.map((sp) => sp.position.clone());
    const dirs = sprites.map(() => new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6));
    await tween(fail ? 0.5 : 0.18, (k) => {
      sprites.forEach((sp, i) => {
        if (fail) sp.position.copy(starts[i]).addScaledVector(dirs[i], k);
        else sp.position.copy(starts[i]).lerp(into, ease(k));
        sp.material.opacity = 1 - k;
      });
    });
    sprites.forEach((sp) => {
      scene.remove(sp);
      sp.material.map.dispose();
      sp.material.dispose();
    });
    if (!fail) particles(into, color, { n: 20, speed: 2.5, up: 1 });

    castingNow = false;
    // Круг гаснет, книга закрывается и опускается уже после срыва — не ждём.
    tween(0.6, (k) => {
      for (const m of circle.userData.mats) m.opacity = m.userData.max * (1 - k);
      light.intensity = 20 * (1 - k);
      pages.copy(color).multiplyScalar(1 - k);
      pose.bookOpen = 1 - ease(k);
      pose.cast = 1 - ease(k);
    }).then(() => {
      scene.remove(circle, light);
      circle.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    });
  }

  /** Заклинание «На оружие»: свет стекает со страниц гримуара на клинок. */
  async function playImbue(color) {
    const c = new THREE.Color(color);
    const from = bookPos();
    const motes = Array.from({ length: 7 }, (_, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), glowMat(c));
      m.userData.delay = i * 0.05;
      scene.add(m);
      return m;
    });
    await tween(0.55, (k) => {
      for (const m of motes) {
        const local = Math.min(1, Math.max(0, (k - m.userData.delay) / 0.6));
        const to = bladePoint();
        m.position.copy(from).lerp(to, ease(local));
        m.position.y += Math.sin(local * Math.PI) * 0.4;
        m.material.opacity = 1 - local * 0.5;
      }
    });
    for (const m of motes) {
      scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    for (let i = 0; i < 4; i++) particles(bladePoint(), c, { n: 10, speed: 2, up: 2 });
  }

  // ---------- главный вход: сыграть результат каста ----------
  /**
   * @param result CastResult из ядра
   * @param ctx { runes, targetSide, aim, kinds, findReactions, resolveCondition }
   *   aim: auto — по выбранной цели, forward — по линии взгляда, weapon — на клинок (см. TargetAim в ядре)
   * @returns список попаданий с мировыми реакциями и условиями — для журнала метрик
   */
  async function playCast(result, { runes = [], targetSide, aim, kinds, findReactions, resolveCondition }) {
    const report = { hits: [], worldReactions: [], conditions: [], weapon: false };
    if (castingNow || striking || heroBlocked()) return null;

    // На оружие: каст без цели, энергия уходит в клинок. Само зачарование хранит app (setEnchant).
    // Сейчас заклинаний на оружие нет — зачарование вернётся на этапе О3 (оружие + магия).
    if (aim === 'weapon') {
      await playCasting(result, runes, null);
      if (!result.visual) {
        await playBackfire('rune_scatter');
        return report;
      }
      if (!result.empty) await playImbue(result.visual.color);
      for (const id of result.backfires.map((b) => b.id)) playBackfire(id);
      report.weapon = !result.empty;
      return report;
    }

    // Кого задевает заклинание.
    let primary;
    let center;
    let to;
    let radius = 7.5;
    if (aim === 'forward') {
      // Без наводки: летит по линии взгляда, задевает первый манекен на пути.
      const shot = forwardShot();
      primary = shot.hit;
      to = shot.hit ? null : shot.end;
      center = onGround(shot.hit?.group.position ?? shot.end);
      if (!shot.hit) radius = 2;
    } else if (targetSide === 'self') primary = player;
    else if (targetSide === 'ally') primary = ally;
    else if (targetSide === 'any' && point) center = point.clone();
    else primary = selected;
    center ??= primary.group.position.clone();

    // Автонаводка и точка — маг разворачивается к цели; «Вперёд» — бьёт туда, куда смотрит.
    await playCasting(result, runes, aim === 'forward' ? null : center);
    if (!result.visual) {
      await playBackfire('rune_scatter');
      return report;
    }

    const others = foes
      .filter((d) => d !== primary && canHit(d))
      .map((d) => ({ d, dist: d.group.position.distanceTo(center) }))
      .filter((x) => x.dist < radius)
      .sort((a, b) => a.dist - b.dist)
      .map((x) => x.d);
    const hitList = primary ? [primary] : [];
    for (const d of others) if (hitList.length < result.targets) hitList.push(d);

    const from = bookPos();
    await playForm(result.visual, from, to ?? chest(center));

    for (const id of result.backfires.map((b) => b.id)) playBackfire(id, primary);
    if (result.empty) return report;

    // «Развеять» (SceneCast.dispel): на себя — снять с мага чужую магию и поставить антимагию; на цель —
    // снять с неё магические состояния и сорвать заклинание, которое она готовит.
    if (result.dispel) {
      const d = result.dispel;
      if (primary === player) {
        for (const s of d.states) player.states.delete(s);
        setState(player, d.ward, d.wardSeconds);
        particles(chest(player.group.position), 0xffffff, { n: 50, speed: 3 });
        floatText(above(player.group.position, 3), `антимагия · ${d.wardSeconds} с`, '#e7e9ee', true);
        return report;
      }
      for (const e of hitList) {
        let removed;
        let interrupted = false;
        if (e.core) ({ removed, interrupted } = combat.enemies.dispel(e.core, d.states, now()));
        else removed = d.states.filter((s) => e.states.delete(s));
        particles(chest(e.group.position), 0xffffff, { n: 40, speed: 3 });
        const what = removed.map((s) => STATE_NAMES[s] ?? s).join(', ');
        floatText(above(e.group.position, 3.2), interrupted ? 'заклинание сорвано!' : removed.length ? `развеяно: ${what}` : 'магии нет', '#e7e9ee', true);
        report.hits.push({ name: e.name, surface: e.surfaceName, amount: 0, world: [], conditionMet: true });
      }
      return report;
    }

    // «Воскресить» (SceneCast.raise, высший блок): ближайший павший у точки попадания (на себя — у мага) встаёт
    // духом и дерётся за мага seconds, потом снова падает. Павшие — враги долины и свои существа.
    if (result.raise) {
      const r = result.raise;
      const at = primary === player ? player.group.position.clone() : (to ?? center).clone();
      const t = now();
      let best = null;
      let bd = r.radius;
      for (const f of enemies) {
        const c = f.core;
        if (c.mode !== 'dead' || t - c.deadAt > r.memory) continue;
        const p = world.toLocal([c.x, c.z]);
        const dd = Math.hypot(p.x - at.x, p.z - at.z);
        if (dd < bd) [best, bd] = [{ enemy: c, pos: p }, dd];
      }
      for (const s of fallenSummons) {
        const dd = Math.hypot(s.x - at.x, s.z - at.z);
        if (t - s.at <= r.memory && dd < bd) [best, bd] = [{ summon: s, pos: new THREE.Vector3(s.x, 0, s.z) }, dd];
      }
      if (!best) {
        floatText(above(at, 2.4), `рядом нет павших (${r.radius} м)`, '#8b93a7', true);
        return report;
      }
      best.pos.y = world ? world.groundAt(best.pos.x, best.pos.z) : 0;
      summonReact = findReactions;
      let e;
      if (best.enemy) {
        const spec = specFromFallen(best.enemy.type, r, summonRules);
        e = addSummon(spec, best.pos, new THREE.Color(result.visual.color), best.enemy.type.parts);
      } else {
        const s = best.summon;
        fallenSummons.splice(fallenSummons.indexOf(s), 1);
        const spec = { ...s.spec, name: `Дух: ${s.spec.name}`, hp: Math.max(1, Math.round(s.spec.hp * r.hpShare)), lasts: r.seconds };
        e = addSummon(spec, best.pos, s.color);
      }
      e.raised = true;
      floatText(above(best.pos, 3.2), `встал на ${r.seconds} с`, '#c9a7ff', true);
      report.summoned = e.name;
      return report;
    }

    // «Остановить» на себя (SceneCast.timeStop, radius > 0): волна от мага — все вокруг замирают, сам маг — нет.
    if (result.timeStop?.radius > 0 && primary === player) {
      const ts = result.timeStop;
      const wave = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), glowMat(new THREE.Color(result.visual.color), 0.6));
      wave.material.side = THREE.DoubleSide;
      wave.rotation.x = -Math.PI / 2;
      temp(wave, 0.8, (k, m) => {
        m.position.copy(above(player.group.position, 0.15));
        m.scale.setScalar(Math.max(0.01, k * ts.radius));
        m.material.opacity = 0.6 * (1 - k);
      });
      let stopped = 0;
      for (const f of foes) {
        if (!canHit(f) || f.group.position.distanceTo(player.group.position) > ts.radius) continue;
        setState(f, ts.state, ts.seconds);
        tint(f, 0x9aa8ff, 0.8);
        stopped++;
      }
      floatText(above(player.group.position, 3), `время остановлено · ${ts.seconds} с`, '#9aa8ff', true);
      report.stopped = stopped;
      return report;
    }

    // «Призвать» (SceneCast.summon): в точке попадания появляется существо и дерётся за мага.
    // На себя — рядом с магом. Цель и место заклинание не трогает: оживлённое — уже не снаряд.
    if (result.summon) {
      summonReact = findReactions;
      let at = (to ?? center).clone();
      if (primary === player) at = player.group.position.clone().add(new THREE.Vector3(Math.sin(yaw) * -1.6 + 1.2, 0, Math.cos(yaw) * -1.6));
      else if (primary) at.add(player.group.position.clone().sub(at).setY(0).normalize().multiplyScalar(1.8));
      if (world) at = world.standNear(world.toArea(at.x, at.z));
      at.y = world ? world.groundAt(at.x, at.z) : 0;
      const e = addSummon(result.summon, at, new THREE.Color(result.visual.color));
      report.summoned = e.name;
      return report;
    }

    // «Переместить» (SceneCast.teleport): маг переносится в точку попадания, к цели — на шаг перед ней.
    // В долине — на ближайшее место, где можно стоять (правила шага walk.ts).
    if (result.teleport) {
      const dest = (to ?? center).clone().setY(0);
      if (primary && primary !== player) dest.add(player.group.position.clone().sub(dest).setY(0).normalize().multiplyScalar(1.5));
      particles(above(player.group.position, 1), new THREE.Color(result.visual.color), { n: 40, speed: 3, up: 2 });
      if (world) {
        airborne = false;
        moveTo(world.standNear(world.toArea(dest.x, dest.z)));
      } else moveTo(new THREE.Vector3(THREE.MathUtils.clamp(dest.x, -WORLD_EDGE, WORLD_EDGE), 0, THREE.MathUtils.clamp(dest.z, -WORLD_EDGE, WORLD_EDGE)));
      particles(above(player.group.position, 1), new THREE.Color(result.visual.color), { n: 40, speed: 3, up: 2 });
      floatText(above(player.group.position, 2.6), 'перенос', result.visual.color, true);
      if (view !== 'overview') updateCamera(1, true);
    }

    const color = new THREE.Color(result.visual.color);
    const support = kinds.length > 0 && kinds.every((k) => k === 'support');
    const harm = kinds.some((k) => k === 'harm' || k === 'control');

    // Попали в землю (точка или «Вперёд» мимо цели): реакции с поверхностью долины — по тем же меткам.
    if (!primary && world) playGround(result, center, report, kinds.includes('harm'));

    // Условие проверяется до того, как заклинание изменит мир.
    const outcomes = new Map(
      hitList.map((e) => [e, resolveCondition(result.condition, { tags: effectiveTags(e), hpRatio: e.hp / e.maxHp })]),
    );

    // «Отсрочка»: глиф пульсирует на целях, потом срабатывает.
    const delay = Math.max(0, ...[...outcomes.values()].map((o) => o.delay));
    if (delay > 0) {
      for (const e of hitList) {
        const glyph = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 6), glowMat(color));
        glyph.material.side = THREE.DoubleSide;
        glyph.rotation.x = -Math.PI / 2;
        glyph.position.copy(above(e.group.position, 0.07));
        temp(glyph, delay, (k, m) => {
          m.rotation.z = k * 6;
          m.material.opacity = 0.3 + Math.abs(Math.sin(k * (8 + k * 20))) * 0.7;
        });
        floatText(above(e.group.position, 3.3), `⏳ ${delay} с`, CAT_COLOR.condition, true);
      }
      await wait(delay);
    }

    for (const e of hitList) {
      const cond = outcomes.get(e);
      if (result.condition && result.condition.kind !== 'delay') {
        floatText(
          above(e.group.position, 3.6),
          `${cond.met ? '✓' : '✗'} ${result.condition.name} ×${cond.mul}`,
          cond.met ? '#6fe07a' : '#8b93a7',
          true,
        );
        report.conditions.push({ id: result.condition.id, name: result.condition.name, met: cond.met, mul: cond.mul, reason: cond.reason, target: e.name });
      }

      particles(chest(e.group.position), color, { n: 30, speed: 3.5 });
      // Реакции внутри самого заклинания (из ядра) — вспышка на цели и состояние.
      for (const r of result.reactions) {
        particles(chest(e.group.position), FX_COLOR[r.fx] ?? 0xffffff, { n: 25, speed: 2.5, up: 2 });
        r.adds.forEach((tag) => setState(e, tag));
      }
      // Реакции с поверхностью и состояниями мира: те же правила, другие метки.
      const world = findReactions(result.tags, effectiveTags(e));
      let bonus = 0;
      for (const r of world) {
        bonus += r.powerBonus;
        report.worldReactions.push(r.id);
        r.adds.forEach((tag) => setState(e, tag));
        tintSurface(e, FX_COLOR[r.fx] ?? 0xffffff, 2.5);
        particles(above(e.group.position, 0.3), FX_COLOR[r.fx] ?? 0xffffff, { n: 50, speed: 3, up: 2, spread: 1.6, life: 1.4 });
        floatText(above(e.group.position, 3.2), `${r.name}!`, '#f0b85a', true);
        if (r.id === 'chain' || r.id === 'electrified') {
          // Цепь: разряд перескакивает на ближайший проводящий манекен.
          const next = foes
            .filter((d) => d !== e && canHit(d) && !hitList.includes(d) && effectiveTags(d).some((t) => t === 'conductive' || t === 'wet'))
            .sort((a, b) => a.group.position.distanceTo(e.group.position) - b.group.position.distanceTo(e.group.position))[0];
          if (next && next.group.position.distanceTo(e.group.position) < 12) {
            lightning(chest(e.group.position), chest(next.group.position), color);
            const dmg = Math.round(result.powerPerTarget * 0.5);
            floatText(above(next.group.position, 2.4), `−${dmg} ⚡`, '#c9a7ff');
            setState(next, 'stunned', 2);
            setHp(next, next.hp - dmg);
          }
        }
      }

      const amount = Math.round((result.powerPerTarget + bonus) * cond.mul * 10) / 10;
      const healsEnemy = support && (e.kind === 'dummy' || e.kind === 'enemy' || e.kind === 'animal');
      if (support) {
        floatText(above(e.group.position, 2.4), `+${amount}`, healsEnemy ? '#ffd84a' : '#6fe07a');
        setHp(e, e.hp + amount);
      } else if (harm && amount > 0) {
        floatText(above(e.group.position, 2.4), `−${amount}`, '#ff8a5a');
        setHp(e, e.hp - amount);
      }
      // Действия кроме силы: путы и замедление — состояние, толчок — враг правда отлетает (по правилам шага).
      for (const a of result.applies) {
        // Подчинение: сильный (здоровья больше, чем берёт заклинание) сопротивляется — сначала ранить.
        if (result.charm && a.state === result.charm.state) {
          if (e.hp > result.charm.maxHp) {
            floatText(above(e.group.position, 3.4), `сопротивляется (≤ ${result.charm.maxHp} здоровья)`, '#8b93a7', true);
            continue;
          }
          floatText(above(e.group.position, 3.4), 'подчинён!', '#c9a7ff', true);
        }
        // Остановка времени на цель — на столько секунд, сколько дала сила заклинания.
        if (a.state) setState(e, a.state, result.timeStop && a.state === result.timeStop.state ? result.timeStop.seconds : undefined);
        if (a.push && e.core) combat.enemies.push(e.core, ...areaOf(player.group.position), a.push);
      }

      let prev = null;
      for (const m of result.visual.motion) {
        const motion = m === 'repeat' ? prev : m;
        if (motion) await playMotion(motion, e, color);
        prev = motion;
      }
      report.hits.push({ name: e.name, surface: e.surfaceName, amount, world: world.map((r) => r.id), conditionMet: cond.met });
    }
    return report;
  }

  function reset() {
    handleAllies(allies.clear());
    combat?.reset();
    wild?.fauna.reset();
    wild?.loot?.reset();
    for (const e of entities) {
      if (e.kind === 'enemy' || e.kind === 'animal') {
        e.mat.color.copy(e.baseColor);
        continue; // место и здоровье врага — у боя, существа — у ядра (ниже)
      }
      e.group.position.copy(e.home);
      e.group.rotation.set(0, 0, 0);
      e.group.scale.setScalar(1);
      e.mat.color.copy(e.baseColor);
      e.states.clear();
      if (e.patch) e.patch.material.color.copy(e.surfaceBase);
      setHp(e, e.maxHp);
    }
    scene.children.filter((o) => o.userData.mushroom).forEach((o) => scene.remove(o));
    world?.resetMagic();
    if (world && view === 'overview') {
      controls.target.set(0, 0, 0.5);
      placeOverviewCamera();
    }
    yaw = 0;
    pitch = DEFAULT_PITCH;
    Object.assign(pose, createPose());
  }

  // ---------- оружие: удар и зачарование ----------
  /** Меняет оружие в руке (строка data/weapons.json). Зачарование остаётся на руке мага. */
  function setWeapon(w) {
    weapon = w;
    setSword(player.rig, gear, w);
  }

  /** Накладывает зачарование (из ядра: enchantFromCast) или снимает его (null). */
  function setEnchant(e) {
    enchant = e;
    enchantUntil = e ? now() + e.duration : 0;
    if (!e) return;
    for (const r of e.reactions) {
      floatText(above(player.group.position, 2.6), `${r.name}!`, '#f0b85a', true);
      for (let i = 0; i < 3; i++) particles(bladePoint(), FX_COLOR[r.fx] ?? 0xffffff, { n: 12, speed: 2, up: 2 });
    }
    if (e.conflict) playBackfire(e.conflict.id);
  }

  /** Дуга следа от клинка: тонкое полукольцо по ширине удара, гаснет за долю секунды. */
  function slashTrail(color, reach, arcDeg) {
    const arc = THREE.MathUtils.degToRad(arcDeg);
    const g = new THREE.Group();
    const look = warrior.strikeLook.slash; // числа вида — warrior.json → strikeLook
    const m = new THREE.Mesh(new THREE.RingGeometry(reach * look.from, reach * look.to, look.segments, 1, Math.PI / 2 - arc / 2, arc), glowMat(color, look.opacity));
    m.material.side = THREE.DoubleSide;
    m.rotation.x = -Math.PI / 2;
    g.add(m);
    g.position.copy(above(player.group.position, look.height));
    g.rotation.set(0, yaw, look.tilt);
    scene.add(g);
    return tween(look.time, (k) => (m.material.opacity = look.opacity * (1 - k))).then(() => {
      scene.remove(g);
      m.geometry.dispose();
      m.material.dispose();
    });
  }

  /** Стрела: тонкая линия от мага к цели, гаснет за 0,3 с. */
  function arrowTrail(color, from, to) {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const look = warrior.strikeLook.arrow;
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: look.opacity }));
    scene.add(line);
    return tween(look.time, (k) => (line.material.opacity = look.opacity * (1 - k))).then(() => {
      scene.remove(line);
      geo.dispose();
      line.material.dispose();
    });
  }

  /** Цель стрелы: выбранная, если она впереди и в пределах reach, иначе ближайшая в конусе arc. */
  function arrowTarget(reach, arcDeg) {
    const facing = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const ok = (d) => {
      if (!canHit(d)) return false;
      const to = d.group.position.clone().sub(player.group.position).setY(0);
      return to.length() <= reach && facing.angleTo(to) <= Math.max(THREE.MathUtils.degToRad(arcDeg) / 2, 0.8);
    };
    if (selected && ok(selected)) return selected;
    let best = null;
    let bestDist = Infinity;
    for (const d of foes) {
      if (!ok(d)) continue;
      const to = d.group.position.clone().sub(player.group.position).setY(0);
      if (facing.angleTo(to) > THREE.MathUtils.degToRad(arcDeg) / 2) continue;
      if (to.length() < bestDist) {
        bestDist = to.length();
        best = d;
      }
    }
    return best;
  }

  /**
   * Приём оружия. use — приём из ядра (kit.weapon(id).move): time, reach, arc, ranged, push и hit(targetTags) —
   * урон, метки, реакции. Ближний — задевает всех в пределах reach и ширины arc перед магом (360° — вокруг);
   * стрела — одну цель впереди. Возвращает отчёт для журнала и мастерства: кого задели (target, what).
   */
  async function playStrike(use) {
    if (!weapon || striking || castingNow || heroBlocked() || defense?.blocking()) return null;
    const computeStrike = use.hit;
    striking = true;
    pulseCrosshair();
    const report = { hits: [] };
    const dur = use.time + 0.3;
    const hitAt = 0.48;
    let done = false;
    const color = new THREE.Color(enchant?.color ?? weapon.glow ?? warrior.strikeLook.slash.color);
    await tween(dur, (k) => {
      pose.strike = k;
      if (done || k < hitAt) return;
      done = true;
      const facing = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      let targets;
      if (use.ranged) {
        const t = arrowTarget(use.reach, use.arc);
        targets = t ? [t] : [];
        const from = above(player.group.position, warrior.strikeLook.arrow.height);
        arrowTrail(color, from, t ? chest(t.group.position) : from.clone().addScaledVector(facing, use.reach));
      } else {
        slashTrail(color, use.reach, Math.min(use.arc, 359));
        targets = foes.filter((d) => {
          if (!canHit(d)) return false;
          const to = d.group.position.clone().sub(player.group.position).setY(0);
          const dist = to.length();
          if (dist > use.reach + 0.45) return false;
          return dist <= 0.3 || use.arc >= 360 || facing.angleTo(to) <= THREE.MathUtils.degToRad(use.arc) / 2;
        });
      }
      for (const d of targets) {
        const to = d.group.position.clone().sub(player.group.position).setY(0);
        const res = computeStrike(effectiveTags(d));
        const at = chest(d.group.position);
        particles(at, color, { n: 18, speed: 3 });
        for (const r of res.reactions) {
          particles(above(d.group.position, 0.3), FX_COLOR[r.fx] ?? 0xffffff, { n: 30, speed: 2.5, up: 2, spread: 1.4 });
          tintSurface(d, FX_COLOR[r.fx] ?? 0xffffff, 2);
          floatText(above(d.group.position, 3.1), `${r.name}!`, '#f0b85a', true);
        }
        res.adds.forEach((tag) => setState(d, tag));
        floatText(above(d.group.position, 2.4), `−${res.damage}`, enchant ? enchant.color : '#ffd0a0');
        setHp(d, d.hp - res.damage);
        // Отдача: манекен качается от удара.
        const tilt = to.normalize();
        tween(0.5, (q) => d.group.rotation.set(tilt.z * Math.sin(q * Math.PI) * 0.25 * (1 - q), 0, -tilt.x * Math.sin(q * Math.PI) * 0.25 * (1 - q)));
        // Отбросить (удар щитом, размах): враг — по правилам шага, манекен стоит на месте.
        if (use.push && d.core) combat.enemies.push(d.core, ...areaOf(player.group.position), use.push);
        const target = d.core ? 'enemy' : 'dummy';
        const what = d.core ? d.core.type.id : d.name;
        report.hits.push({ name: d.name, surface: d.surfaceName, damage: res.damage, parts: res.parts, reactions: res.reactions.map((r) => r.id), target, what });
      }
      // Объекты долины перед магом: заросли рубятся (прочность), пламенный клинок поджигает дерево. Стрела — нет.
      if (world && !use.ranged) {
        const hit = world.strikeAt(player.group.position, facing, use.reach, Math.min(use.arc, 359), computeStrike, now());
        if (hit.object) {
          const at = above(player.group.position, 1.2).addScaledVector(facing, weapon.reach * 0.7);
          particles(at, color, { n: 18, speed: 3 });
          for (const r of hit.reactions) floatText(above(at, 1.4), `${r.name}!`, '#f0b85a', true);
          for (const c of hit.changes) floatText(above(at, 2), c.state, '#ffffff', true);
          report.hits.push({ name: hit.surface, surface: `объект: ${hit.surface}`, damage: computeStrike(hit.tags).damage, parts: [], reactions: hit.reactions.map((r) => r.id), target: 'object', what: hit.surface });
        }
      }
    });
    pose.strike = -1;
    striking = false;
    return report;
  }

  // ---------- прицеливание ----------
  /** Направление взгляда: в обзоре — куда повёрнут маг (по горизонтали), от лица — куда смотрит камера. */
  const aimDir = () => (view === 'overview' ? new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)) : lookDir());

  /** Линия «Вперёд»: первый манекен рядом с линией взгляда или точка в конце полёта. */
  function forwardShot() {
    const origin = above(player.group.position, 1.4);
    const dir = aimDir();
    let hit = null;
    let best = FORWARD_RANGE;
    for (const d of foes) {
      if (!canHit(d)) continue;
      const v = chest(d.group.position).sub(origin);
      const t = v.dot(dir);
      if (t <= 0 || t >= best) continue;
      if (v.addScaledVector(dir, -t).length() < FORWARD_HIT_RADIUS) {
        hit = d;
        best = t;
      }
    }
    let len = best;
    if (!world) {
      if (dir.y < -0.01) len = Math.min(len, origin.y / -dir.y); // упирается в землю
    } else {
      // Рельеф: идём по лучу шагами по полметра, пока не уткнёмся в склон, воду, ствол или стену.
      for (let s = 0.5; s < len; s += 0.5) {
        const p = origin.clone().addScaledVector(dir, s);
        if (p.y <= topY(p.x, p.z) || world.blocksShot(p)) {
          len = s;
          if (hit && s < best) hit = null; // склон закрыл цель
          break;
        }
      }
    }
    return { hit, end: origin.clone().addScaledVector(dir, len) };
  }

  /** Автонаводка от лица: манекен ближе всех к прицелу становится целью «Врага». */
  function autoLock() {
    if (view === 'overview' || point) return;
    const origin = above(player.group.position, 1.4);
    const dir = aimDir();
    let best = null;
    let bestAngle = AUTO_LOCK_ANGLE;
    for (const d of foes) {
      if (!canHit(d)) continue;
      const v = chest(d.group.position).sub(origin);
      if (v.length() > 40) continue;
      const a = dir.angleTo(v);
      if (a < bestAngle) {
        bestAngle = a;
        best = d;
      }
    }
    if (best && best !== selected) select(best);
    crosshair?.classList.toggle('on-target', !!best);
  }

  function pulseCrosshair() {
    if (!crosshair) return;
    crosshair.classList.remove('pulse');
    void crosshair.offsetWidth; // перезапуск CSS-анимации
    crosshair.classList.add('pulse');
  }

  // ---------- камера: обзор, 3-е и 1-е лицо ----------
  // Обзор — свободная орбита над полигоном. 3-е лицо — камера за плечом мага,
  // 1-е — из его глаз (тело скрыто, руки с мечом и гримуаром видны).
  // WASD — ходьба во всех видах; перетаскивание мышью или захват мыши (полный экран) — взгляд.
  const DEFAULT_PITCH = -0.12;
  let view = 'overview';
  let yaw = 0;
  let pitch = DEFAULT_PITCH;
  let followDist = 4.5;
  let castingNow = false;
  let lastFrame = now();
  let lastLookMove = 0;
  const keys = new Set();

  function placeOverviewCamera() {
    // На узком экране отодвигаем камеру, чтобы все манекены были в кадре.
    const k = Math.min(2, Math.max(0.85, 1.35 / camera.aspect));
    camera.position.copy(controls.target).add(CAMERA_OFFSET.clone().multiplyScalar(k));
    camera.lookAt(controls.target);
  }

  function setView(mode) {
    view = ['overview', 'third', 'first'].includes(mode) ? mode : 'overview';
    controls.enabled = view === 'overview';
    for (const m of player.rig.body) m.visible = view !== 'first';
    // В долине обзор всегда над магом: он мог уйти далеко от полигона.
    if (world && view === 'overview') controls.target.copy(player.group.position);
    if (view === 'overview') placeOverviewCamera();
    else updateCamera(1, true);
  }

  /** Плавно повернуть мага (и камеру за ним) к точке. */
  function turnTo(pos) {
    const d = pos.clone().sub(player.group.position);
    if (d.lengthSq() < 0.01) return;
    const from = yaw;
    let to = Math.atan2(-d.x, -d.z);
    // Кратчайший поворот, без оборота через спину.
    to = from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
    tween(0.2, (k) => (yaw = from + (to - from) * ease(k)));
  }

  const lookDir = () =>
    new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

  /** Ходьба. От лица — относительно взгляда; в обзоре — относительно камеры, маг поворачивается по ходу. */
  function updateMovement(dt) {
    const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const moving = !castingNow && heroAlive() && (fwd || side);
    pose.walk += ((moving ? 1 : 0) - pose.walk) * Math.min(1, dt * 10);
    if (!moving) return;
    const base = view === 'overview' ? Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) : yaw;
    const move = new THREE.Vector3(-Math.sin(base) * fwd + Math.cos(base) * side, 0, -Math.cos(base) * fwd - Math.sin(base) * side).normalize();
    const speed = world?.params.walkSpeed ?? WALK_SPEED; // в долине — из data/terrain.json
    // Замедлен, опутан, ускорен — combat.json → states.
    // Броня и поднятый блок — warrior.json (defense.moveMul).
    const status = (combat ? combat.hero.status.move : 1) * (defense ? defense.moveMul() : 1);
    const step = move.clone().multiplyScalar(speed * dt * (striking ? 0.4 : 1) * status);
    if (world) walkOnTerrain(step);
    else {
      const p = player.group.position.add(step);
      p.x = THREE.MathUtils.clamp(p.x, -WORLD_EDGE, WORLD_EDGE);
      p.z = THREE.MathUtils.clamp(p.z, -WORLD_EDGE, WORLD_EDGE);
    }
    pose.walkPhase += dt * 9;
    if (view === 'overview' && !striking) {
      const to = Math.atan2(-move.x, -move.z);
      yaw += Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)) * Math.min(1, dt * 12);
    }
  }

  /**
   * Шаг по рельефу: не круче walkableSlope вверх, не глубже wadeDepth, не за край области; в прыжке —
   * уступ до jump.height, у лозы и груды камней — вверх по любой крутизне (правила — world.canStep,
   * src/world/walk.ts). Если прямо нельзя, маг скользит вдоль препятствия по одной из осей.
   */
  function walkOnTerrain(step) {
    const from = player.group.position.clone();
    const tries = [step, new THREE.Vector3(step.x, 0, 0), new THREE.Vector3(0, 0, step.z)];
    const ok = tries.map((s) => from.clone().add(s)).find((to) => world.canStep(from, to, airborne));
    if (ok) moveTo(ok);
  }

  // ---------- рывок и блок (выносливость — src/world/defense.ts, числа — data/warrior.json) ----------
  /**
   * Рывок по WASD (без направления — назад): distance м за time с по правилам шага. Пока длится
   * неуязвимость (dodge.invuln), удары по магу проходят мимо. Возвращает '' или почему нельзя.
   */
  function dodge() {
    if (!defense || !warrior) return '';
    const params = warrior.dodge;
    const blocked = heroBlocked();
    if (blocked) return blocked;
    if (castingNow) return 'Маг колдует';
    const r = defense.dodge(now());
    if (!r.ok) return r.why;
    const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const base = view === 'overview' && (fwd || side) ? Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) : yaw;
    const f = fwd || side ? fwd : -1;
    const dir = new THREE.Vector3(-Math.sin(base) * f + Math.cos(base) * side, 0, -Math.cos(base) * f - Math.sin(base) * side).normalize();
    let done = 0;
    tween(params.time, (k) => {
      const want = params.distance * ease(k);
      const step = dir.clone().multiplyScalar(want - done);
      done = want;
      if (world) walkOnTerrain(step);
      else {
        const p = player.group.position.add(step);
        p.x = THREE.MathUtils.clamp(p.x, -WORLD_EDGE, WORLD_EDGE);
        p.z = THREE.MathUtils.clamp(p.z, -WORLD_EDGE, WORLD_EDGE);
      }
    });
    particles(above(player.group.position, 0.2), 0xd8dde6, { n: 16, speed: 2, up: 0.5, spread: 1, life: 0.5, size: 0.12 });
    return '';
  }
  /** Поднять или опустить блок (держать клавишу). Оглушённый и мёртвый не держит. */
  function setBlock(on) {
    if (!defense) return;
    if (on && !heroBlocked() && !castingNow && !striking) defense.blockUp(now());
    else if (!on) defense.blockDown(now());
  }

  // ---------- прыжок (только в долине; высота и падение — data/terrain.json → jump) ----------
  /** В воздухе: высота ног (м) и скорость вверх (м/с). */
  let airborne = false;
  let airY = 0;
  let airV = 0;
  function jump() {
    if (!world || airborne || castingNow || !heroAlive()) return;
    const { height, gravity } = world.params.jump;
    airborne = true;
    airY = player.group.position.y;
    airV = Math.sqrt(2 * gravity * height);
  }
  function updateJump(dt) {
    if (!airborne) return;
    // Точная парабола при любом dt: средняя скорость за кадр — так высота прыжка ровно jump.height.
    const g = world.params.jump.gravity;
    airY += (airV - (g * dt) / 2) * dt;
    airV -= g * dt;
    const p = player.group.position;
    const ground = world.groundAt(p.x, p.z);
    if (airY <= ground && airV < 0) {
      airborne = false;
      p.y = ground;
    } else p.y = Math.max(ground, airY);
  }

  /** Поставить мага в точку на земле (в прыжке — не ниже его высоты). В обзоре камера едет вместе с ним. */
  function moveTo(pos) {
    const p = player.group.position;
    const groundY = world ? world.groundAt(pos.x, pos.z) : 0;
    const next = new THREE.Vector3(pos.x, airborne ? Math.max(groundY, airY) : groundY, pos.z);
    const delta = next.clone().sub(p);
    p.copy(next);
    if (view === 'overview') {
      controls.target.add(delta);
      camera.position.add(delta);
    }
  }

  function updateCamera(dt, snap = false) {
    const dir = lookDir();
    const pos = player.group.position;
    if (view === 'first') {
      camera.position.copy(pos).add(new THREE.Vector3(0, EYE_HEIGHT, 0)).addScaledVector(dir, 0.12);
    } else {
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const want = pos.clone().add(new THREE.Vector3(0, 2.3, 0)).addScaledVector(right, 0.8).addScaledVector(dir, -followDist);
      want.y = Math.max(topY(want.x, want.z) + 0.5, want.y); // камера не уходит под склон
      camera.position.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 10));
    }
    camera.lookAt(camera.position.clone().add(dir));
  }

  function look(dx, dy, k) {
    if (view === 'overview') return;
    yaw -= dx * k;
    pitch = THREE.MathUtils.clamp(pitch - dy * k * 0.8, -1.2, 1.1);
    lastLookMove = now();
  }

  // Перетаскивание мышью — поворот взгляда (короткий клик по-прежнему выбирает цель).
  let dragFrom = null;
  // Свободный взгляд (полный экран): мышь без нажатия крутит камеру. С захватом мыши курсор
  // не упирается в край экрана; если браузер захват запретил — работает по обычным движениям мыши.
  let freeLook = false;
  const locked = () => document.pointerLockElement === renderer.domElement;
  const aiming = () => freeLook || locked();
  renderer.domElement.addEventListener('pointerdown', (ev) => {
    if (aiming()) {
      if (freeLook && !locked()) lockPointer();
      // Полный экран: ЛКМ — удар, ПКМ — заклинание.
      if (ev.button === 0) onStrike?.();
      if (ev.button === 2) onCast?.();
      return;
    }
    if (view === 'overview') return;
    dragFrom = [ev.clientX, ev.clientY];
    renderer.domElement.setPointerCapture(ev.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', (ev) => {
    if (aiming()) return look(ev.movementX, ev.movementY, 0.0024);
    if (!dragFrom) return;
    look(ev.clientX - dragFrom[0], ev.clientY - dragFrom[1], 0.005);
    dragFrom = [ev.clientX, ev.clientY];
  });
  renderer.domElement.addEventListener('pointerup', () => (dragFrom = null));
  renderer.domElement.addEventListener('contextmenu', (ev) => ev.preventDefault());
  renderer.domElement.addEventListener('wheel', (ev) => {
    if (view !== 'third') return;
    ev.preventDefault();
    followDist = THREE.MathUtils.clamp(followDist + ev.deltaY * 0.005, 2.5, 9);
  }, { passive: false });

  /** Захват мыши: курсор пропадает, мышь двигает только камеру, прицел — в центре экрана. */
  function lockPointer() {
    if (view === 'overview') setView('third');
    try {
      renderer.domElement.requestPointerLock()?.catch?.(() => {});
    } catch {
      /* браузер отказал — остаётся перетаскивание */
    }
  }
  function unlockPointer() {
    if (locked()) document.exitPointerLock();
  }
  function setFreeLook(on) {
    freeLook = on;
    if (on) lockPointer();
    else unlockPointer();
  }

  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  addEventListener('keydown', (ev) => {
    if (ev.target instanceof HTMLInputElement || !MOVE_KEYS.includes(ev.code)) return;
    ev.preventDefault();
    keys.add(ev.code);
  });
  addEventListener('keyup', (ev) => keys.delete(ev.code));
  addEventListener('blur', () => keys.clear());

  /** Свечение и излучение клинка: своё (glow оружия) и от зачарования — ярче и чаще. */
  function updateBlade(t) {
    if (!gear.sword) return;
    if (enchant && t > enchantUntil) setEnchant(null);
    const glow = enchant?.color ?? weapon?.glow;
    const mat = gear.sword.bladeMat;
    if (glow) {
      mat.emissive.set(glow);
      mat.emissiveIntensity = (enchant ? 1.1 : 0.55) + Math.sin(t * 6) * 0.2;
    } else mat.emissiveIntensity = 0;
    const every = enchant ? 0.07 : 0.22;
    if (glow && t - lastEmit > every) {
      lastEmit = t;
      particles(bladePoint(), glow, { n: enchant ? 3 : 2, speed: 0.6, up: 2, spread: 0.4, life: 0.6, size: 0.07 });
    }
  }

  // ---------- цикл ----------
  const v = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  // Размер холста запоминаем в resize(): getBoundingClientRect в каждом project() — это пересчёт
  // раскладки страницы десятки раз за кадр.
  const view2d = { width: 1, height: 1 };
  function project(pos) {
    v.copy(pos).project(camera);
    return [(v.x * 0.5 + 0.5) * view2d.width, (-v.y * 0.5 + 0.5) * view2d.height, v.z < 1];
  }

  function resize() {
    const r = container.getBoundingClientRect();
    view2d.width = r.width;
    view2d.height = r.height;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.updateProjectionMatrix();
    if (view === 'overview') placeOverviewCamera();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  renderer.setAnimationLoop(() => {
    const t = now();
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const k = Math.min(1, (t - tw.t0) / tw.dur);
      tw.fn(k);
      if (k >= 1) {
        tweens.splice(i, 1);
        tw.resolve();
      }
    }
    marker.position.copy(selected.group.position).setY(selected.group.position.y + 0.05);
    marker.visible = !point;
    marker.rotation.z = t;
    pointMarker.scale.setScalar(1 + Math.sin(t * 4) * 0.1);

    const dt = Math.min(0.05, t - lastFrame);
    lastFrame = t;
    updateMovement(dt);
    updateJump(dt);
    player.group.rotation.y = yaw;
    applyPose(player.rig, gear, pose);
    applyPose(ally.rig, allyGear, allyPose);
    if (view === 'overview') controls.update();
    else updateCamera(dt);
    autoLock();
    crosshair?.classList.toggle('moving', t - lastLookMove < 0.12 || pose.walk > 0.5);
    updateBlade(t);
    rage?.update(t, dt);
    // Блок: оглушили — опускается сам; поза догоняет за ~0,1 с.
    if (defense?.blocking() && heroBlocked()) defense.blockDown(t);
    pose.block += ((defense?.blocking() ? 1 : 0) - pose.block) * Math.min(1, dt * 14);
    if (world) {
      // Тени считаются в квадрате вокруг мага (render.json → shadow.radius) — солнце ходит за ним.
      sun.position.copy(player.group.position).add(SUN_OFFSET);
      sun.target.position.copy(player.group.position);
      // Бой: враги думают и ходят, огонь жжёт, маг получает удары — до отрисовки, чтобы враги стояли где надо.
      // Куда смотрит маг — для блока спереди (src/world/defense.ts).
      if (combat) handleCombat(combat.update(t, dt, ...areaOf(player.group.position), -Math.sin(yaw), -Math.cos(yaw), decoys));
      world.update(camera, player.group.position, t);
      if (wild) handleWild(wild.drain());
    }
    if (allies.list.length) updateAllies(t, dt);
    renderer.render(scene, camera);
    world?.updateLabels(project, player.group.position);

    for (const e of entities) {
      // Подписи врагов — только живых, вынырнувших и недалеко.
      if (wildling(e) && (!canHit(e) || e.group.position.distanceTo(player.group.position) > ENEMY_LABEL_DISTANCE)) {
        if (e.label._shown !== false) placeLabel(e.label, 0, 0, (e.label._shown = false));
        continue;
      }
      e.label._shown = true;
      const [x, y, vis] = project(tmp.copy(e.group.position).setY(e.group.position.y + 2.5));
      // От 1-го лица своя подпись не нужна — она висела бы над головой камеры.
      placeLabel(e.label, x, y, vis && !(view === 'first' && e === player));
      // Здоровье меняет не только setHp: враги бьют мага, огонь жжёт, здоровье возвращается само.
      const hpShare = e.hp / e.maxHp;
      if (e.label._hp !== hpShare) {
        e.label._hp = hpShare;
        e.label._hpBar ??= e.label.querySelector('.hp > div');
        e.label._hpBar.style.width = `${hpShare * 100}%`;
      }
      const isSel = e === selected && !point;
      if (e.label.classList.contains('selected') !== isSel) {
        e.label.classList.toggle('selected', isSel);
        e.label.querySelector('.surf').textContent = isSel && e.surfaceTags ? e.surfaceTags : e.surfaceName;
      }
      // Временные состояния: подпись и угольки, пока горит. Без состояний — ничего не считаем.
      // Враг-маг во время каста показывает цепочку: её можно подсмотреть и повторить.
      const casting = e.core?.action?.kind === 'spell' ? e.core.action.spell.chain : '';
      if (!e.states.size && !e.label._stText && !casting) continue;
      let stText = casting ? `✦ ${casting}` : '';
      let burning = false;
      for (const [tag, until] of e.states) {
        if (until <= t) continue;
        stText += (stText ? ' · ' : '') + (STATE_NAMES[tag] ?? tag);
        burning ||= tag === 'burning';
      }
      if (e.label._stText !== stText) e.label._st.textContent = e.label._stText = stText;
      if (burning && t - e.lastEmber > 0.3) {
        e.lastEmber = t;
        particles(above(e.group.position, 0.4), 0xff7a2a, { n: 8, speed: 1.5, up: 4, spread: 0.8, life: 0.8, size: 0.14 });
      }
    }
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      const k = (t - f.t0) / f.life;
      if (k >= 1) {
        f.el.remove();
        floats.splice(i, 1);
        continue;
      }
      const [x, y] = project(tmp.copy(f.pos).setY(f.pos.y + k * 1.2));
      placeLabel(f.el, x, y, true, '-50%');
      f.el.style.opacity = String(Math.round((1 - k * k) * 20) / 20);
    }

    // Мини-карта и «Под ногами» (app.js) — только когда маг сдвинулся, повернулся или магия изменила мир.
    const pos = player.group.position;
    const worldVersion = world ? world.magic.version : 0;
    if (onMove && (pos.x !== lastPos.x || pos.z !== lastPos.z || yaw !== lastYaw || worldVersion !== lastWorld)) {
      lastPos.copy(pos);
      lastYaw = yaw;
      lastWorld = worldVersion;
      onMove();
    }
  });
  let onMove = null;
  let lastWorld = -1;
  const lastPos = new THREE.Vector3(NaN, 0, 0);
  let lastYaw = NaN;
  if (new URLSearchParams(location.search).has('stats')) showStats(renderer, scene, camera, container, world);

  return {
    playCast,
    playStrike,
    setWeapon,
    setEnchant,
    reset,
    select,
    setView,
    setFreeLook,
    get view() { return view; },
    get selected() { return selected; },
    get point() { return point; },
    get enchantLeft() { return enchant ? Math.max(0, enchantUntil - now()) : 0; },
    /** Ярость воина: сила усиления (warrior.json → inner) или 0 — погасить. */
    setRage(power) {
      rage?.set(power);
    },
    dummies,
    world,
    /** Бой долины (или null на полигоне): герой, враги. */
    combat,
    /** Маг занят: идёт каст или удар. */
    get busy() { return castingNow || striking; },
    /** Почему маг сейчас не может колдовать и бить ('' — может). */
    heroBlocked,
    /** После экрана смерти: маг у последней значимой точки. Возвращает точку области. */
    respawnHero,
    /** Прыжок (Пробел в долине). На полигоне ничего не делает. */
    jump,
    /** Рывок (warrior.json → dodge): '' или почему нельзя. */
    dodge,
    /** Блок оружием: держать — true, отпустить — false. */
    setBlock,
    /** Перенести мага в точку (мини-карта, «Перейти к…»). Только в долине. */
    teleport(pos) {
      if (!world || castingNow || striking) return;
      airborne = false;
      moveTo(pos);
      if (view !== 'overview') updateCamera(1, true);
    },
    get playerPos() { return player.group.position; },
    get yaw() { return yaw; },
    /** fn() — после кадра, в котором маг сдвинулся или повернулся (мини-карта, «Под ногами»). */
    onMove(fn) {
      onMove = fn;
      lastYaw = NaN; // первый вызов — сразу в ближайшем кадре
    },
    /** Что под ногами мага: поверхность, её метки, высота над уровнем площадки, глубина воды. */
    groundInfo() {
      if (!world) return null;
      const p = player.group.position;
      const w = world.waterLevelAt(p.x, p.z);
      return {
        surface: world.surfaceAt(p.x, p.z),
        // Магия меняет место: «Лес — горит», лёд на реке. tags — метки места с учётом состояния.
        state: world.stateAt(p.x, p.z),
        tags: world.tagsAt(p.x, p.z),
        height: p.y,
        depth: w === null ? 0 : Math.max(0, w - p.y),
      };
    },
  };
}
