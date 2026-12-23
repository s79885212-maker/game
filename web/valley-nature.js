// Природа вокруг героя в песочнице: натуральные тропинки и мелочь под ногами.
//
// Тропинки (data/paths.json, src/world/paths.ts). Сетка рельефа — 2 м, и дорога, покрашенная по узлам,
// выглядела лесенкой из клеток. Теперь тропа — лента по рельефу: гладкая кривая через точки дороги,
// неровные края, колеи на трактах, светлые вытоптанные пятна, а край плавно уходит в траву (прозрачность
// в цвете вершин). Земля под лентой красится цветом соседней травы (pathGround в buildGround), чтобы из-под
// мягкого края не проглядывали клетки. Лента режется на куски по ~60 м: кусок вне кадра не рисуется
// (three.js сам отсекает по сфере), дальше тумана — тоже.
//
// Мелочь (data/clutter.json, src/world/clutter.ts): пучки травы, цветы, папоротник, грибы, галька и
// камешки по краям троп — только в круге radius вокруг камеры. Один InstancedMesh на вариант модели;
// пересчёт — когда камера сдвинулась на rebuild метров, порциями по кадрам (frame-slices.js), а рисуются только
// квадраты в кадре (cell-instances.js). К краю круга мелочь уменьшается до нуля, чтобы
// не выскакивала. Моделей нет (не запускали npm run models) — мелочи нет, остальное работает.

import * as THREE from 'three';
import { grassyGround, naturalPaths, pathPebbles, pathRibbon, pathTuftSteps, ribbonIndex } from './world/paths.js';
import { mipTexture, NOISE_TILE, roadGrass, sampleTexture } from './world/ground-shade.js';
import { clutterRows, groundTint } from './world/clutter.js';
import { hash } from './world/noise.js';
import { grassMaterial } from './models.js';
import { createCellInstances } from './cell-instances.js';
import { createFrameSlices } from './frame-slices.js';

/** Сэмплов ленты в одном куске (шаг 0,8 м → ~60 м). */
const PIECE = 76;

/**
 * Псевдовиды для loadPropModels: каждый вид мелочи — набор природы с нужным числом вариантов, без уровней.
 * Камешки у троп — отдельный псевдовид из того же набора, что галька.
 */
export function clutterModelKinds(clutter) {
  if (!clutter) return [];
  const layer = (params, prefix) => Object.entries(params.kinds).map(([id, k]) => ({
    id: `${prefix}${id}`,
    modelSet: k.modelSet,
    modelVariants: Math.max(...k.variants) + 1,
    modelLods: [],
    modelFit: 'origin',
  }));
  // Ковёр травы (field) — свои псевдовиды field:<вид>.
  return [...layer(clutter, 'clutter:'), ...(clutter.field ? layer(clutter.field, 'field:') : [])];
}

/**
 * @param o.area, o.t — область и рельеф; o.ax, o.ay, o.az — начало координат сцены в области;
 * o.paths — data/paths.json или null; o.clutter — data/clutter.json или null; o.models — Map из loadPropModels
 * (с псевдовидами clutterModelKinds); o.onPath — маска узлов тропы (pathGround); o.blocked(x, z) — место
 * занято (координаты области); o.groundLook, o.groundParams — рисунок земли (ground-material.js, data/ground.json) или null; o.far — дальше этого ленту не рисовать; o.grass — отбор и пересборка мелочи (render.json → grass); o.seed — сид мира.
 */
export function createNatureView(o) {
  const { area, t, ax, ay, az, paths: pathParams, clutter, models, onPath, blocked, far, grass, seed, groundLook, groundParams } = o;
  const group = new THREE.Group();
  group.name = 'nature';
  const pieces = [];
  const trails = pathParams ? naturalPaths(area, pathParams, seed) : [];
  // Вокруг дороги трава (1) или голая земля города (0): там нет ни обрыва, ни травы посередине.
  const turfAt = pathParams ? grassyGround(area, t, o.colorSurface ?? t.surface) : () => 1;
  if (pathParams) buildRibbons();
  const roadMask = pathParams && groundLook ? buildRoadMask() : null;
  /** Пересборка мелочи: обоим слоям вместе — не больше grass.budget мс за кадр. */
  const slices = createFrameSlices(grass.budget);
  const clutterView = clutter ? buildClutter(clutter, 'clutter:', true) : null;
  // Ковёр травы (clutter.json → field): густые площадки травы ближе к герою, подкрашенные под цвет земли.
  const fieldView = clutter?.field ? buildClutter(clutter.field, 'field:', false) : null;

  // ---------- тропинки ----------
  function buildRibbons() {
    const material = groundLook?.road ?? new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      // Лента почти лежит на земле: сдвиг глубины не даёт земле проступать сквозь неё.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const wet = (x, z) => !Number.isNaN(t.water[Math.round(x / t.cell) + Math.round(z / t.cell) * t.res]);
    trails.forEach((trail, k) => {
      const r = pathRibbon(trail, k, pathParams, seed, heightAtArea, wet, turfAt);
      for (let start = 0; start < r.rows - 1; start += PIECE) {
        const end = Math.min(r.rows - 1, start + PIECE);
        const n = (end - start + 1) * r.across;
        const pos = r.pos.slice(start * r.across * 3, start * r.across * 3 + n * 3);
        for (let i = 0; i < n; i++) {
          pos[i * 3] -= ax;
          pos[i * 3 + 1] -= ay;
          pos[i * 3 + 2] -= az;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(r.rgba.slice(start * r.across * 4, start * r.across * 4 + n * 4), 4));
        if (groundLook) geo.setAttribute('road', new THREE.BufferAttribute(r.road.slice(start * r.across * 4, start * r.across * 4 + n * 4), 4));
        if (groundLook) geo.setAttribute('turf', new THREE.BufferAttribute(r.turf.slice(start * r.across, start * r.across + n), 1));
        geo.setIndex(ribbonIndex(r, start, end));
        geo.computeVertexNormals();
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, material);
        mesh.name = `path:${trail.road}`;
        mesh.receiveShadow = true;
        mesh.renderOrder = -1; // прозрачная лента — раньше воды и эффектов магии
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        pieces.push(mesh);
      }
    });
  }

  /** Где на дороге трава — та же маска, что в шейдере: живые пучки встают ровно на нарисованные клочья. */
  function buildRoadMask() {
    const noise = mipTexture(groundLook.noise);
    const at = (x, z, tile) => sampleTexture(noise, x, z, tile);
    return (x, z, e, q) => roadGrass(groundParams.road, e, q, at(x, z, NOISE_TILE.clump)[0], at(x, z, NOISE_TILE.fray)[1], at(x, z, NOISE_TILE.broad)[2], 0.5);
  }

  function heightAtArea(x, z) {
    return o.heightAt(t, x, z);
  }

  // ---------- мелочь ----------
  // Слой мелочи: params — clutter.json или его field, prefix — псевдовиды моделей (clutterModelKinds),
  // withPebbles — камешки у троп (только основной слой). У ковра (field) пучок подкрашен цветом поверхности.
  function buildClutter(clutter, prefix, withPebbles) {
    // Вид → вариант → InstancedMesh. Ёмкость — с запасом на самый густой луг.
    const cap = Math.ceil((Math.PI * clutter.radius * clutter.radius) / (clutter.cell * clutter.cell));
    const material = grassMaterial();
    const meshes = new Map();
    // Цвет поверхности → множитель для ковра (groundTint): трава у корня в тон земле.
    // Множитель посчитан в sRGB, а цвет экземпляра в three.js линейный — отсюда степень 2,2.
    const surfTint = clutter.tintBase ? area.surfaces.map((sf) => groundTint(sf.color, clutter.tintBase).map((k) => k ** 2.2)) : null;
    for (const [id, kind] of Object.entries(clutter.kinds)) {
      const variants = models.get(`${prefix}${id}`);
      if (!variants) continue;
      for (const v of kind.variants) {
        const geo = variants[v]?.[0]?.geometry;
        if (!geo) continue;
        const mesh = new THREE.InstancedMesh(geo, material, cap);
        mesh.count = 0;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // отбор — свой, по квадратам (cell-instances.js)
        mesh.name = `${prefix}${id}:${v}`;
        group.add(mesh);
        meshes.set(`${id}:${v}`, mesh);
      }
    }
    if (!meshes.size) return null;
    const R = clutter.radius;
    const instances = createCellInstances([...meshes.values()], cap, R, grass.cell);
    const pebbles = withPebbles && pathParams ? pathPebbles(trails, pathParams, seed) : [];
    const pebbleKind = withPebbles && clutter.kinds.pebbles ? 'pebbles' : null;
    const last = new THREE.Vector3(NaN, 0, 0);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const at = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const tint = new THREE.Color();

    /** Собрать мелочь вокруг места (cx, cz) области: генератор — прерваться можно после каждого yield. */
    function* rebuild(cx, cz) {
      instances.begin(cx - ax, cz - az);
      for (const row of clutterRows(area, t, clutter, cx, cz, R, onPath ? (i) => onPath[i] === 1 : undefined, blocked)) {
        for (const it of row) place(it, cx, cz);
        yield;
      }
      if (pebbleKind) {
        const kind = clutter.kinds[pebbleKind];
        pebbles.forEach((p, i) => {
          if ((p.x - cx) ** 2 + (p.z - cz) ** 2 > R * R) return;
          place({ kind: pebbleKind, variant: kind.variants[i % kind.variants.length], x: p.x, z: p.z, rot: p.rot, scale: p.scale }, cx, cz);
        });
        yield;
      }
      // Живая трава на клочьях у дороги и между колеями — в слое ковра.
      if (!withPebbles && roadMask && clutter.kinds.lush && clutter.kinds.dry) {
        const near = (x, z, r) => (x - cx) ** 2 + (z - cz) ** 2 < (R + r) ** 2;
        for (const tufts of pathTuftSteps(trails, pathParams, groundParams.tufts, seed, roadMask, near, turfAt)) {
          for (const it of tufts) {
            if (!Number.isNaN(t.water[Math.round(it.x / t.cell) + Math.round(it.z / t.cell) * t.res]) || blocked?.(it.x, it.z)) continue;
            const kind = it.dry ? 'dry' : 'lush';
            place({ kind, variant: clutter.kinds[kind].variants[0], x: it.x, z: it.z, rot: it.rot, scale: it.scale, tuft: true }, cx, cz);
          }
          yield;
        }
      }
      instances.end();
    }

    /** Одна штука мелочи: размер (к краю круга — меньше), место на рельефе, оттенок. */
    function place(it, cx, cz) {
      const mesh = meshes.get(`${it.kind}:${it.variant}`);
      if (!mesh) return;
      // К краю круга — меньше, у самого края — ноль: мелочь не выскакивает из ниоткуда.
      const d = Math.sqrt((it.x - cx) ** 2 + (it.z - cz) ** 2) / R;
      const fade = d < 0.7 ? 1 : Math.max(0, (1 - d) / 0.3);
      if (fade <= 0.02) return;
      q.setFromAxisAngle(up, it.rot);
      // Сам наклон склона не повторяем: пучок травы и так «стоит» — но опускаем на 3 см, чтобы не висел.
      m.compose(at.set(it.x - ax, heightAtArea(it.x, it.z) - ay + (it.tuft ? 0.02 : -0.03), it.z - az), q, sc.setScalar(it.scale * fade));
      tint.setScalar(0.85 + hash(Math.round(it.x * 7), Math.round(it.z * 7), 31) * 0.25);
      if (surfTint) {
        // Под дорогой узел — «земля», а трава там та же, что рядом: цвет берём без дороги.
        const g = surfTint[(o.colorSurface ?? t.surface)[Math.round(it.x / t.cell) + Math.round(it.z / t.cell) * t.res]] ?? [1, 1, 1];
        tint.setRGB(tint.r * g[0], tint.g * g[1], tint.b * g[2]);
      }
      instances.put(mesh, at, m, it.scale * fade, tint);
    }

    let job = null; // последняя начатая пересборка; доделанную finish() просто пропустит
    return {
      /** Камера ушла на rebuild метров — начать пересборку. */
      follow(cam) {
        const moved = Math.hypot(cam.x - last.x, cam.z - last.z);
        if (moved < clutter.rebuild) return;
        // Прошлая не успела (кадры редкие) — доделать: иначе трава отстанет от героя.
        if (job) slices.finish(job);
        last.copy(cam);
        job = rebuild(cam.x + ax, cam.z + az);
        // Первый раз или герой перенёсся: прежней мелочи тут нет, ждать нельзя.
        if (!(moved < clutter.rebuild * 2)) slices.finish(job);
        else slices.add(job);
      },
      cull: instances.cull,
      count: instances.total,
    };
  }

  const tmpV = new THREE.Vector3();
  return {
    group,
    /** Каждый кадр: дальние куски ленты прячутся, мелочь понемногу пересобирается, когда камера ушла. */
    update(camera) {
      const cameraPos = camera.position;
      for (const p of pieces) {
        const bs = p.geometry.boundingSphere;
        p.visible = tmpV.copy(bs.center).distanceTo(cameraPos) - bs.radius < far;
      }
      fieldView?.follow(cameraPos);
      clutterView?.follow(cameraPos);
      slices.run();
      clutterView?.cull(camera);
      fieldView?.cull(camera);
    },
    /** Сколько пересборок мелочи ещё не доделано (для замеров и проверок). */
    clutterLeft: slices.left,
    /** Сколько мелочи сейчас вокруг камеры (для отладки и тестов). */
    clutterCount: () => (clutterView?.count() ?? 0) + (fieldView?.count() ?? 0),
  };
}
