// 3D-сцена песочницы: серые манекены на поверхностях с метками.
// Визуал собирается из CastResult.visual: цвет — от энергии, геометрия — от формы, движение — от действия.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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
const FX_COLOR = {
  'fire-spread': 0xff7a2a, 'steam-cloud': 0xf0f4f8, 'flash-burst': 0xffe680, 'glow-drip': 0xff4a1a,
  'ice-crust': 0xd8f4ff, 'frost-crack': 0x9fe0ff, 'arc-field': 0xb48cff, 'chain-arc': 0xc9a7ff,
  'dust-swirl': 0xd9c08a, 'vines': 0x4fc05a, 'light-motes': 0xfff2a8, 'rubble': 0x8a6a4a,
  'prism-flare': 0xff9ad5, 'lens-beam': 0x8af0ff,
};

const PLAYER_HOME = new THREE.Vector3(0, 0, 7);
const ALLY_HOME = new THREE.Vector3(-2.6, 0, 8);
const CAMERA_OFFSET = new THREE.Vector3(0, 13, 17);
const ARM_LEN = 0.75;
const WEAK_COLOR = '#b8a6ff';
// Камера от 3-го и 1-го лица.
const WALK_SPEED = 5;
const WORLD_EDGE = 35;
const EYE_HEIGHT = 1.75;
const STATE_SECONDS = 6;
// Подписи временных состояний (метки, которые добавляют реакции).
const STATE_NAMES = {
  burning: '🔥 горит', obscured: 'в пару', molten: 'раскалён', stuck: '❄ вмёрз', slippery: 'скользко',
  stunned: '⚡ оглушён', blinded: 'ослеплён', rooted: 'опутан', knocked_down: 'сбит с ног',
};
const CAT_COLOR = {
  energy: '#ff7a45', object: '#9fb3c8', form: '#7fb8ff', amplifier: '#4fd1c5',
  action: '#d58cff', condition: '#ff8fb1', target: '#f0b85a',
};

export function createScene(container, labelsEl, { onSelect }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f1117);
  scene.fog = new THREE.Fog(0x0f1117, 30, 70);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 0.5);
  camera.position.copy(controls.target).add(CAMERA_OFFSET);
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 8;
  controls.maxDistance = 45;
  controls.enableDamping = true;

  scene.add(new THREE.HemisphereLight(0xbcc8ff, 0x20242e, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(8, 16, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 });
  scene.add(sun);

  const ground = new THREE.Mesh(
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

  // ---------- сущности ----------
  const entities = [];

  function makeLabel(entity) {
    const el = document.createElement('div');
    el.className = 'lbl';
    el.innerHTML = `<div class="name"></div><div class="surf"></div><div class="st"></div><div class="hp"><div></div></div>`;
    el.querySelector('.name').textContent = entity.name;
    el.querySelector('.surf').textContent = entity.surfaceName ?? '';
    labelsEl.appendChild(el);
    return el;
  }

  function makeHumanoid(color, height = 1.8) {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, height * 0.62, 0.5), mat);
    body.position.y = height * 0.42;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mat);
    head.position.y = height * 0.88;
    for (const m of [body, head]) { m.castShadow = true; group.add(m); }
    // Руки на шарнирах в плечах: нужны для анимации каста.
    const arms = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.52, height * 0.7, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2, ARM_LEN, 0.2), mat);
      arm.position.y = -ARM_LEN / 2;
      arm.castShadow = true;
      pivot.add(arm);
      group.add(pivot);
      return pivot;
    });
    return { group, mat, arms };
  }

  function addEntity({ kind, name, pos, color, surface }) {
    const { group, mat, arms } = makeHumanoid(color, kind === 'player' ? 1.9 : 1.8);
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
      kind, name, group, mat, patch, arms,
      /** Временные состояния из реакций: метка → время окончания. Участвуют в условиях. */
      states: new Map(),
      lastEmber: 0,
      baseColor: new THREE.Color(color),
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
  const ally = addEntity({ kind: 'ally', name: 'Союзник', pos: ALLY_HOME, color: 0x3fae6a });
  const dummies = SURFACES.map((s, i) => {
    const x = -12.5 + i * 5;
    const z = -3 - Math.cos(((i - 2.5) / 3) * Math.PI * 0.5) * 2;
    return addEntity({ kind: 'dummy', name: `Манекен ${i + 1}`, pos: new THREE.Vector3(x, 0, z), color: 0x9aa0ab, surface: s });
  });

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
    const hit = ray.intersectObjects(scene.children, true).find((h) => h.object.userData.entity || h.object === ground);
    if (!hit) return;
    if (hit.object.userData.entity && hit.object.userData.entity.kind === 'dummy') select(hit.object.userData.entity);
    else if (hit.object === ground) {
      point = hit.point.clone().setY(0);
      pointMarker.position.set(point.x, 0.05, point.z);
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
    e.hp = Math.max(0, Math.min(e.maxHp, hp));
    e.label.querySelector('.hp > div').style.width = `${(e.hp / e.maxHp) * 100}%`;
    if (e.hp <= 0 && e.kind === 'dummy') {
      floatText(e.group.position.clone().setY(2.6), 'повержен', '#ff6b6b', true);
      tween(0.4, (k) => (e.group.rotation.x = -ease(k) * Math.PI / 2))
        .then(() => wait(1.2))
        .then(() => {
          e.group.rotation.x = 0;
          setHp(e, e.maxHp);
        });
    }
  }

  // ---------- эффекты форм ----------
  // Ладонь — кончик правой руки мага (после замаха она поднята).
  const hand = () => {
    player.group.updateMatrixWorld(true);
    return player.arms[1].localToWorld(new THREE.Vector3(0, -ARM_LEN, 0));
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
        const base = to.clone().setY(0);
        wall.position.copy(base);
        wall.lookAt(player.group.position.x, 0, player.group.position.z);
        temp(wall, 1.8, (k, m) => {
          m.position.y = -1.2 * s + ease(Math.min(1, k * 4)) * 2.4 * s;
          m.material.opacity = k > 0.7 ? 0.6 * (1 - (k - 0.7) / 0.3) : 0.6;
        });
        await wait(0.3);
        break;
      }
      case 'ring': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 8, 48), glowMat(color));
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(to).setY(0.3);
        await temp(ring, 0.6, (k, m) => {
          m.scale.setScalar(0.3 + ease(k) * 6 * s);
          m.material.opacity = 1 - k;
        });
        break;
      }
      case 'aura': {
        const aura = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glowMat(color, 0.3));
        aura.position.copy(to).setY(1);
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
        glyph.position.copy(to).setY(0.06);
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
        return tween(1.4, (k) => (g.position.y = Math.sin(k * Math.PI) * 2.2));
      case 'crystallize':
        return tint(e, 0xbfefff, 2.2);
      case 'flicker':
        particles(chest(g.position), 0xff7a2a, { n: 30, speed: 2, up: 3, spread: 0.6, life: 1.2 });
        return tint(e, 0xff6a2a, 1.4);
      case 'zigzag':
        lightning(g.position.clone().setY(9), chest(g.position), color);
        return tween(0.5, (k) => (g.position.x = home.x + Math.sin(k * 60) * 0.12 * (1 - k)));
      case 'rise':
        return particles(g.position.clone().setY(0.3), 0x8cff9a, { n: 40, speed: 2.5, up: 4, spread: 0.4, life: 1.3 });
      case 'wrap': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.07, 6, 32), glowMat(color));
        ring.rotation.x = Math.PI / 2;
        return temp(ring, 1.5, (k, m) => {
          m.position.copy(g.position).setY(0.3 + (k * 4 % 1) * 1.6);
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
          m.position.copy(g.position).setY(1);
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
          m.position.set(at.x + (Math.random() - 0.5) * 2, 0, at.z + (Math.random() - 0.5) * 2);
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
        particles(hand(), 0xff3030, { n: 40, speed: 3 });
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
        ring.position.copy(player.group.position).setY(1.2);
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
  function setState(e, tag, seconds = STATE_SECONDS) {
    e.states.set(tag, now() + seconds);
  }
  function effectiveTags(e) {
    const t = now();
    return [...e.tags, ...[...e.states].filter(([, until]) => until > t).map(([tag]) => tag)];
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
   * Замах: круг под магом, руны цепочки по очереди вспыхивают вокруг него, руки поднимаются,
   * в конце руны сходятся в ладонь. Длительность — castTime из ядра (усилители её меняют).
   */
  async function playCasting(result, runes, aimAt) {
    const fail = !result.visual;
    const color = new THREE.Color(fail ? '#ff6b6b' : result.visual.color);
    const dur = Math.min(3, Math.max(0.3, result.castTime));
    castingNow = true;
    turnTo(aimAt);

    const circle = magicCircle(color, fail ? [] : result.visual.amplifiers);
    circle.position.copy(player.group.position).setY(0.04);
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
    const [armL, armR] = player.arms;
    const base = player.group.position.clone();

    await tween(dur, (k) => {
      const t = now();
      circle.rotation.z = t * 1.5;
      circle.scale.setScalar(0.6 + ease(Math.min(1, k * 2)) * 0.4);
      for (const m of circle.userData.mats) {
        const flicker = fail ? 0.5 + Math.abs(Math.sin(t * 25)) * 0.5 : 1;
        m.opacity = m.userData.max * Math.min(1, k * 3) * flicker;
      }
      // Руки: вверх и вперёд к концу замаха.
      const raise = ease(Math.min(1, k / 0.5));
      armL.rotation.x = raise * Math.PI * 0.85;
      armR.rotation.x = raise * Math.PI * 0.85;
      armL.rotation.z = -raise * 0.35;
      armR.rotation.z = raise * 0.35;
      light.position.copy(base).setY(2.2);
      light.intensity = k * 25;
      // Руны кружат вокруг мага и загораются по очереди.
      sprites.forEach((sp) => {
        const local = Math.max(0, (k - sp.userData.appear) / 0.2);
        const a = sp.userData.angle + t * 1.2;
        sp.position.set(base.x + Math.cos(a) * 1.5, 1.6 + Math.sin(t * 3 + sp.userData.angle) * 0.12, base.z + Math.sin(a) * 1.5);
        sp.material.opacity = Math.min(1, local);
        sp.scale.set(1.05 * (0.6 + Math.min(1, local) * 0.4), 0.36 * (0.6 + Math.min(1, local) * 0.4), 1);
      });
    });

    // Руны сходятся в ладонь (или разлетаются, если цепочка неверна).
    const palm = hand();
    const starts = sprites.map((sp) => sp.position.clone());
    const dirs = sprites.map(() => new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6));
    await tween(fail ? 0.5 : 0.18, (k) => {
      sprites.forEach((sp, i) => {
        if (fail) sp.position.copy(starts[i]).addScaledVector(dirs[i], k);
        else sp.position.copy(starts[i]).lerp(palm, ease(k));
        sp.material.opacity = 1 - k;
      });
      // Толчок рук вперёд в момент срыва.
      armL.rotation.x = armR.rotation.x = Math.PI * (0.85 - 0.35 * k);
    });
    sprites.forEach((sp) => {
      scene.remove(sp);
      sp.material.map.dispose();
      sp.material.dispose();
    });

    castingNow = false;
    // Круг и руки гаснут уже после срыва — не ждём.
    tween(0.5, (k) => {
      for (const m of circle.userData.mats) m.opacity = m.userData.max * (1 - k);
      light.intensity = 25 * (1 - k);
      armL.rotation.x = armR.rotation.x = Math.PI * 0.5 * (1 - k);
      armL.rotation.z = -0.35 * (1 - k);
      armR.rotation.z = 0.35 * (1 - k);
    }).then(() => {
      scene.remove(circle, light);
      circle.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    });
  }

  // ---------- главный вход: сыграть результат каста ----------
  /**
   * @param result CastResult из ядра
   * @param ctx { runes, targetSide, kinds, findReactions, resolveCondition }
   * @returns список попаданий с мировыми реакциями и условиями — для журнала метрик
   */
  async function playCast(result, { runes = [], targetSide, kinds, findReactions, resolveCondition }) {
    const report = { hits: [], worldReactions: [], conditions: [] };

    // Кого задевает заклинание.
    let primary;
    let center;
    if (targetSide === 'self') primary = player;
    else if (targetSide === 'ally') primary = ally;
    else if (targetSide === 'any' && point) center = point.clone();
    else primary = selected;
    center ??= primary.group.position.clone();

    await playCasting(result, runes, center);
    if (!result.visual) {
      await playBackfire('rune_scatter');
      return report;
    }

    const others = dummies
      .filter((d) => d !== primary)
      .map((d) => ({ d, dist: d.group.position.distanceTo(center) }))
      .filter((x) => x.dist < 7.5)
      .sort((a, b) => a.dist - b.dist)
      .map((x) => x.d);
    const hitList = primary ? [primary] : [];
    for (const d of others) if (hitList.length < result.targets) hitList.push(d);

    const from = hand();
    const to = chest(center);
    await playForm(result.visual, from, to);

    for (const id of result.backfires.map((b) => b.id)) playBackfire(id, primary);
    if (result.empty) return report;

    const color = new THREE.Color(result.visual.color);
    const support = kinds.length > 0 && kinds.every((k) => k === 'support');
    const harm = kinds.some((k) => k === 'harm' || k === 'control');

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
        glyph.position.copy(e.group.position).setY(0.07);
        temp(glyph, delay, (k, m) => {
          m.rotation.z = k * 6;
          m.material.opacity = 0.3 + Math.abs(Math.sin(k * (8 + k * 20))) * 0.7;
        });
        floatText(e.group.position.clone().setY(3.3), `⏳ ${delay} с`, CAT_COLOR.condition, true);
      }
      await wait(delay);
    }

    for (const e of hitList) {
      const cond = outcomes.get(e);
      if (result.condition && result.condition.kind !== 'delay') {
        floatText(
          e.group.position.clone().setY(3.6),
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
        particles(e.group.position.clone().setY(0.3), FX_COLOR[r.fx] ?? 0xffffff, { n: 50, speed: 3, up: 2, spread: 1.6, life: 1.4 });
        floatText(e.group.position.clone().setY(3.2), `${r.name}!`, '#f0b85a', true);
        if (r.id === 'chain' || r.id === 'electrified') {
          // Цепь: разряд перескакивает на ближайший проводящий манекен.
          const next = dummies
            .filter((d) => d !== e && !hitList.includes(d) && effectiveTags(d).some((t) => t === 'conductive' || t === 'wet'))
            .sort((a, b) => a.group.position.distanceTo(e.group.position) - b.group.position.distanceTo(e.group.position))[0];
          if (next && next.group.position.distanceTo(e.group.position) < 12) {
            lightning(chest(e.group.position), chest(next.group.position), color);
            const dmg = Math.round(result.powerPerTarget * 0.5);
            floatText(chest(next.group.position).setY(2.4), `−${dmg} ⚡`, '#c9a7ff');
            setState(next, 'stunned', 2);
            setHp(next, next.hp - dmg);
          }
        }
      }

      const amount = Math.round((result.powerPerTarget + bonus) * cond.mul * 10) / 10;
      const healsEnemy = support && e.kind === 'dummy';
      if (support) {
        floatText(chest(e.group.position).setY(2.4), `+${amount}`, healsEnemy ? '#ffd84a' : '#6fe07a');
        setHp(e, e.hp + amount);
      } else if (harm) {
        floatText(chest(e.group.position).setY(2.4), `−${amount}`, '#ff8a5a');
        setHp(e, e.hp - amount);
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
    for (const e of entities) {
      e.group.position.copy(e.home);
      e.group.rotation.set(0, 0, 0);
      e.group.scale.setScalar(1);
      e.mat.color.copy(e.baseColor);
      e.states.clear();
      e.arms.forEach((a) => a.rotation.set(0, 0, 0));
      if (e.patch) e.patch.material.color.copy(e.surfaceBase);
      setHp(e, e.maxHp);
    }
    scene.children.filter((o) => o.userData.mushroom).forEach((o) => scene.remove(o));
    yaw = 0;
    pitch = DEFAULT_PITCH;
  }

  // ---------- камера: обзор, 3-е и 1-е лицо ----------
  // Обзор — свободная орбита над полигоном. 3-е лицо — камера за плечом мага,
  // 1-е — из его глаз (тело и голова скрыты, руки видны во время каста).
  // В обоих режимах: WASD — ходьба, перетаскивание мышью — поворот взгляда.
  const DEFAULT_PITCH = -0.12;
  let view = 'overview';
  let yaw = 0;
  let pitch = DEFAULT_PITCH;
  let followDist = 4.5;
  let castingNow = false;
  let lastFrame = now();
  const keys = new Set();
  const [playerBody, playerHead] = player.group.children;

  function placeOverviewCamera() {
    // На узком экране отодвигаем камеру, чтобы все манекены были в кадре.
    const k = Math.min(2, Math.max(0.85, 1.35 / camera.aspect));
    camera.position.copy(controls.target).add(CAMERA_OFFSET.clone().multiplyScalar(k));
    camera.lookAt(controls.target);
  }

  function setView(mode) {
    view = ['overview', 'third', 'first'].includes(mode) ? mode : 'overview';
    controls.enabled = view === 'overview';
    playerBody.visible = playerHead.visible = view !== 'first';
    if (view === 'overview') placeOverviewCamera();
    else {
      yaw = player.group.rotation.y;
      updateFollowCamera(1, true);
    }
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

  function updateFollowCamera(dt, snap = false) {
    // Ходьба относительно взгляда. Во время каста маг стоит.
    if (!castingNow) {
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      if (fwd || side) {
        const move = new THREE.Vector3(-Math.sin(yaw) * fwd + Math.cos(yaw) * side, 0, -Math.cos(yaw) * fwd - Math.sin(yaw) * side);
        const p = player.group.position.addScaledVector(move.normalize(), WALK_SPEED * dt);
        p.x = THREE.MathUtils.clamp(p.x, -WORLD_EDGE, WORLD_EDGE);
        p.z = THREE.MathUtils.clamp(p.z, -WORLD_EDGE, WORLD_EDGE);
      }
    }
    const dir = lookDir();
    const pos = player.group.position;
    let want;
    if (view === 'first') {
      want = pos.clone().add(new THREE.Vector3(0, EYE_HEIGHT, 0)).addScaledVector(dir, 0.15);
      camera.position.copy(want); // от 1-го лица без сглаживания — иначе укачивает
    } else {
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      want = pos.clone().add(new THREE.Vector3(0, 2.3, 0)).addScaledVector(right, 0.8).addScaledVector(dir, -followDist);
      want.y = Math.max(0.4, want.y);
      camera.position.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 10));
    }
    camera.lookAt(camera.position.clone().add(dir));
  }

  // Перетаскивание мышью — поворот взгляда (короткий клик по-прежнему выбирает цель).
  let dragFrom = null;
  renderer.domElement.addEventListener('pointerdown', (ev) => {
    if (view === 'overview') return;
    dragFrom = [ev.clientX, ev.clientY];
    renderer.domElement.setPointerCapture(ev.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', (ev) => {
    if (!dragFrom || view === 'overview') return;
    yaw -= (ev.clientX - dragFrom[0]) * 0.005;
    pitch = THREE.MathUtils.clamp(pitch - (ev.clientY - dragFrom[1]) * 0.004, -1.2, 1.1);
    dragFrom = [ev.clientX, ev.clientY];
  });
  renderer.domElement.addEventListener('pointerup', () => (dragFrom = null));
  renderer.domElement.addEventListener('wheel', (ev) => {
    if (view !== 'third') return;
    ev.preventDefault();
    followDist = THREE.MathUtils.clamp(followDist + ev.deltaY * 0.005, 2.5, 9);
  }, { passive: false });

  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  addEventListener('keydown', (ev) => {
    if (view === 'overview' || ev.target instanceof HTMLInputElement || !MOVE_KEYS.includes(ev.code)) return;
    ev.preventDefault();
    keys.add(ev.code);
  });
  addEventListener('keyup', (ev) => keys.delete(ev.code));
  addEventListener('blur', () => keys.clear());

  // ---------- цикл ----------
  const v = new THREE.Vector3();
  function project(pos) {
    v.copy(pos).project(camera);
    const r = renderer.domElement.getBoundingClientRect();
    return [(v.x * 0.5 + 0.5) * r.width, (-v.y * 0.5 + 0.5) * r.height, v.z < 1];
  }

  function resize() {
    const r = container.getBoundingClientRect();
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
    const target = point ?? selected.group.position;
    marker.position.set(selected.group.position.x, 0.05, selected.group.position.z);
    marker.visible = !point;
    marker.rotation.z = t;
    pointMarker.scale.setScalar(1 + Math.sin(t * 4) * 0.1);
    void target;

    const dt = Math.min(0.05, t - lastFrame);
    lastFrame = t;
    player.group.rotation.y = yaw;
    if (view === 'overview') controls.update();
    else updateFollowCamera(dt);
    renderer.render(scene, camera);

    for (const e of entities) {
      const [x, y, vis] = project(e.group.position.clone().setY(2.5));
      // От 1-го лица своя подпись не нужна — она висела бы над головой камеры.
      e.label.style.display = vis && !(view === 'first' && e === player) ? '' : 'none';
      e.label.style.left = `${x}px`;
      e.label.style.top = `${y}px`;
      const isSel = e === selected && !point;
      if (e.label.classList.contains('selected') !== isSel) {
        e.label.classList.toggle('selected', isSel);
        e.label.querySelector('.surf').textContent = isSel && e.surfaceTags ? e.surfaceTags : e.surfaceName;
      }
      // Временные состояния: подпись и угольки, пока горит.
      const active = [...e.states].filter(([, until]) => until > t).map(([tag]) => tag);
      const stText = active.map((tag) => STATE_NAMES[tag] ?? tag).join(' · ');
      const stEl = e.label.querySelector('.st');
      if (stEl.textContent !== stText) stEl.textContent = stText;
      if (active.includes('burning') && t - e.lastEmber > 0.3) {
        e.lastEmber = t;
        particles(e.group.position.clone().setY(0.4), 0xff7a2a, { n: 8, speed: 1.5, up: 4, spread: 0.8, life: 0.8, size: 0.14 });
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
      const [x, y] = project(f.pos.clone().setY(f.pos.y + k * 1.2));
      f.el.style.left = `${x}px`;
      f.el.style.top = `${y}px`;
      f.el.style.opacity = String(1 - k * k);
    }
  });

  return { playCast, reset, select, setView, get view() { return view; }, get selected() { return selected; }, get point() { return point; }, dummies };
}
