// Основа сцены: рисовальщик, камера, солнце, земля полигона. Отсюда берётся stage — общий объект сцены:
// в нём то, что пришло из app.js (options), общее состояние (state) и всё, чем делятся друг с другом части scene-*.js.
// Каждая часть забирает из stage готовое, а свои функции отдаёт в него же (scene.js → createScene).
// Что создаётся позже самой части, она зовёт через stage.имя — в момент вызова оно уже есть.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { isSoftwareRenderer } from './scene-perf.js';

// Небо и туман в долине; солнце ставится относительно мага, чтобы тени были рядом с ним.
const SKY = 0x9cc3e6;

const SUN_OFFSET = new THREE.Vector3(8, 16, 10);

export const CAMERA_OFFSET = new THREE.Vector3(0, 13, 17);

/** Взгляд вниз, с которым маг стоит в начале (рад). */
export const DEFAULT_PITCH = -0.12;

/** options — параметры createScene: container, labelsEl, world, обработчики onCast, onStrike… */
export function createStage(options) {
  const { world, container, labelsEl } = options;
  /** Что меняется по ходу игры и нужно нескольким частям сцены. */
  const state = {
    view: 'overview', // вид: 'overview' — обзор, 'third' и 'first' — от 3-го и 1-го лица
    yaw: 0, // куда повёрнут маг (рад)
    pitch: DEFAULT_PITCH, // взгляд вверх-вниз (рад)
    selected: null, // выбранная цель — сущность
    point: null, // выбранная точка земли или null
    castingNow: false, // идёт каст
    striking: false, // идёт удар оружием
    weapon: null, // оружие в руке (data/weapons.json)
    enchant: null, // зачарование клинка или null
    summonReact: null, // реакции меток (kit.react) для ударов существ — приходят с кастом
  };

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

  const hemi = world ? new THREE.HemisphereLight(0xe3eeff, 0x5a5040, 1.1) : new THREE.HemisphereLight(0xbcc8ff, 0x20242e, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, world ? 2 : 1.6);
  sun.position.copy(SUN_OFFSET);
  sun.castShadow = true;
  // Тени — в квадрате 2·radius метров вокруг мага (солнце ходит за ним). Чем меньше квадрат и карта,
  // тем дешевле: в тень рисуются только объекты внутри квадрата.
  const { mapSize, radius } = quality.shadow;
  sun.shadow.mapSize.set(mapSize, mapSize);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius });
  scene.add(sun, sun.target);
  // Время суток: свет, туман и небо ведёт valley-daylight.js; числа выше — ясный день.
  world?.daylight?.attach(scene, { hemi, sun, camera, software: !!quality.software && isSoftwareRenderer(renderer) });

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

  /**
   * Солнце ходит за магом: тени считаются в квадрате вокруг него (render.json → shadow.radius).
   * t — секунды: где солнце или луна и каким светом светят — по часу (valley-daylight.js).
   */
  function moveSun(pos, t) {
    if (world?.daylight) {
      world.daylight.update(t, pos);
      return;
    }
    sun.position.copy(pos).add(SUN_OFFSET);
    sun.target.position.copy(pos);
  }

  return { ...options, state, scene, above, renderer, camera, ground, onGround, controls, topY, moveSun };
}
