// Земля и вода долины: квадраты с уровнями подробности, сшитые в один меш; тропинки и мелочь под ногами (valley-nature.js).
// Далёкие квадраты рисуются реже, квадраты за туманом не рисуются вовсе (docs/world/performance.md).

import * as THREE from 'three';
import { heightAt, waterAt } from './world/terrain.js';
import { createNatureView } from './valley-nature.js';
import { pathGround } from './world/paths.js';
import { createGroundLook } from './ground-material.js';
import { fallPoints, spreadWater } from './world/water-look.js';
import { createWaterView } from './valley-water.js';
import { freeze, speckle } from './valley-shared.js';

/** Узлы сетки от a до b с шагом step; последний — ровно b. */
function span(a, b, step) {
  const out = [];
  for (let i = a; i < b; i += step) out.push(i);
  out.push(b);
  return out;
}

export function createGround(valley) {
  const { res, t, cell, ax, ay, az, render, area, nature, props, kindById, propsParams, propModels, solidNear } = valley;

  /**
   * Квадрат сетки [x0..x1]×[z0..z1] с шагом step (номера узлов, не метры) — массивы вершин,
   * нормалей, цветов и треугольников. y — высоты узлов; colors, normals — по узлам полной сетки
   * (null: без цвета / нормаль вверх); keep(x0, z0, x1, z1) — рисовать ли клетку; skirt — юбка
   * вниз по краю, метров. Координаты — сцены. Пустой квадрат — null.
   */
  function chunkData(x0, z0, x1, z1, step, { y, colors = null, normals = null, keep = null, skirt = 0 }) {
    const xs = span(x0, x1, step);
    const zs = span(z0, z1, step);
    const nx = xs.length;
    const cs = colors ? colors.length / (res * res) : 0; // чисел на цвет узла
    const pos = [];
    const nor = [];
    const col = [];
    const idx = [];
    const vert = (ix, iz, dy) => {
      const i = ix + iz * res;
      // Узел без уровня (вода над сушей) в треугольники не попадает, но NaN сломал бы габариты меша.
      const h = Number.isNaN(y[i]) ? t.heights[i] - 1 : y[i];
      pos.push(ix * cell - ax, h - ay - dy, iz * cell - az);
      if (normals) nor.push(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
      else nor.push(0, 1, 0);
      for (let c = 0; c < cs; c++) col.push(colors[i * cs + c]);
      return pos.length / 3 - 1;
    };
    for (const iz of zs) for (const ix of xs) vert(ix, iz, 0);
    for (let j = 0; j < zs.length - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        if (keep && !keep(xs[i], zs[j], xs[i + 1], zs[j + 1])) continue;
        const a = i + j * nx;
        const c = a + nx;
        idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    if (!idx.length) return null;
    if (skirt) {
      // Юбка: полоса вниз вдоль каждого края, лицом наружу. Сосед другой подробности стыкуется
      // с этим квадратом не точно — юбка закрывает щель, в которую иначе было бы видно небо.
      // На внешнем краю долины соседа нет — там юбка была бы видна стеной.
      const nz = zs.length;
      const rows = [
        { row: xs.map((_, i) => i), out: true, edge: z0 === 0 }, // север (−z)
        { row: xs.map((_, i) => i + (nz - 1) * nx), out: false, edge: z1 === res - 1 }, // юг (+z)
        { row: zs.map((_, j) => j * nx), out: false, edge: x0 === 0 }, // запад (−x)
        { row: zs.map((_, j) => j * nx + nx - 1), out: true, edge: x1 === res - 1 }, // восток (+x)
      ].filter((r) => !r.edge);
      for (const { row, out } of rows) {
        const low = row.map((k) => vert(xs[k % nx], zs[Math.floor(k / nx)], skirt));
        for (let k = 0; k < row.length - 1; k++) {
          const [a, b, c, d] = [row[k], row[k + 1], low[k], low[k + 1]];
          if (out) idx.push(a, b, c, b, d, c);
          else idx.push(a, c, b, b, c, d);
        }
      }
    }
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), col: colors ? new Float32Array(col) : null, idx };
  }

  /**
   * Земля (или вода) — квадраты по render.terrain.chunk клеток, у каждого заранее посчитаны уровни
   * lod ({ step, until }: подробность step до until метров от камеры). Рисуются они одним мешем:
   * когда камера отходит на rebuild метров, выбираем уровень каждого квадрата и сшиваем всё
   * в одну геометрию. Один вызов отрисовки вместо полусотни — на слабой видеокарте (и тем более
   * на программном рендере) каждый вызов стоит дороже, чем тысячи лишних треугольников.
   */
  function stitchedChunks(name, lod, material, opts) {
    const size = render.terrain.chunk;
    const chunks = [];
    for (let z0 = 0; z0 < res - 1; z0 += size) {
      for (let x0 = 0; x0 < res - 1; x0 += size) {
        const x1 = Math.min(x0 + size, res - 1);
        const z1 = Math.min(z0 + size, res - 1);
        // Сразу считаем только самый грубый уровень (он дешёвый и говорит, есть ли в квадрате что
        // рисовать). Подробные — при первой нужде и остаются в памяти: на карте 2048 м все уровни
        // всех квадратов заранее — это сотни мегабайт и долгая загрузка, а маг видит малую часть.
        const coarse = chunkData(x0, z0, x1, z1, lod[lod.length - 1].step, opts);
        if (!coarse) continue;
        const box = { x0, z0, x1, z1 };
        const levels = lod.map((level, k) => ({ from: k ? lod[k - 1].until : 0, step: level.step, box, data: k === lod.length - 1 ? coarse : undefined }));
        const mid = Math.round((x0 + x1) / 2) + Math.round((z0 + z1) / 2) * res;
        const center = new THREE.Vector3(((x0 + x1) / 2) * cell - ax, t.heights[mid] - ay, ((z0 + z1) / 2) * cell - az);
        chunks.push({ center, levels });
      }
    }
    if (!chunks.length) return null;
    const cs = opts.colors ? opts.colors.length / (res * res) : 0;
    const mesh = freeze(new THREE.Mesh(new THREE.BufferGeometry(), material));
    mesh.name = name;
    mesh.frustumCulled = false; // камера всегда внутри долины — проверять нечего
    let builtAt = null;

    /** Пересобрать, если камера отошла от места прошлой сборки дальше render.terrain.rebuild метров. */
    function update(cameraPos) {
      if (builtAt && builtAt.distanceTo(cameraPos) < render.terrain.rebuild) return;
      builtAt = cameraPos.clone();
      // Квадраты дальше тумана не рисуются вовсе (за туманом их всё равно не видно).
      const cutoff = render.fog.far + size * cell;
      const picked = [];
      for (const { center, levels } of chunks) {
        const d = center.distanceTo(cameraPos);
        if (d > cutoff) continue;
        let best = levels[0];
        for (const l of levels) if (d >= l.from) best = l;
        if (best.data === undefined) {
          const { x0, z0, x1, z1 } = best.box;
          best.data = chunkData(x0, z0, x1, z1, best.step, opts);
        }
        if (best.data) picked.push(best.data);
      }
      const verts = picked.reduce((s, c) => s + c.pos.length / 3, 0);
      const tris = picked.reduce((s, c) => s + c.idx.length, 0);
      const pos = new Float32Array(verts * 3);
      const nor = new Float32Array(verts * 3);
      const col = cs ? new Float32Array(verts * cs) : null;
      const idx = verts > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
      let v = 0;
      let k = 0;
      for (const c of picked) {
        pos.set(c.pos, v * 3);
        nor.set(c.nor, v * 3);
        if (col) col.set(c.col, v * cs);
        for (const i of c.idx) idx[k++] = i + v;
        v += c.pos.length / 3;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, cs));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      mesh.geometry.dispose(); // старая геометрия уходит и из памяти видеокарты
      mesh.geometry = geo;
    }
    return { mesh, update };
  }

  function buildGround() {
    // Цвет и нормаль узла считаем по полной сетке один раз: у квадратов разной подробности
    // на общем краю они совпадают, и шва по свету не видно.
    const n = res * res;
    const h = t.heights;
    // С рисунком земли (ground.json) цвет узлов шейдер берёт из своей карты — цвет вершин не нужен.
    const colors = groundLook ? null : new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    // Дно под водой — своего цвета (look.json → base): синеву даёт сама вода, иначе прозрачной ей не быть.
    const surf = area.surfaces.map((s) => new THREE.Color((s.id === 'water' && nature.look.ground.surfaces.water?.base) || s.color));
    // Под натуральной тропой — цвет соседней травы: саму тропу рисует лента (valley-nature.js).
    const colorSurface = underPaths?.surface ?? t.surface;
    for (let iz = 0; iz < res; iz++) {
      for (let ix = 0; ix < res; ix++) {
        const i = ix + iz * res;
        if (colors) {
          const c = surf[colorSurface[i]];
          const k = 0.9 + speckle(ix, iz) * 0.16;
          colors[i * 3] = c.r * k;
          colors[i * 3 + 1] = c.g * k;
          colors[i * 3 + 2] = c.b * k;
        }
        const dx = h[Math.max(0, ix - 1) + iz * res] - h[Math.min(res - 1, ix + 1) + iz * res];
        const dz = h[ix + Math.max(0, iz - 1) * res] - h[ix + Math.min(res - 1, iz + 1) * res];
        const len = Math.hypot(dx, 2 * cell, dz);
        normals[i * 3] = dx / len;
        normals[i * 3 + 1] = (2 * cell) / len;
        normals[i * 3 + 2] = dz / len;
      }
    }
    // Lambert вместо Standard (PBR): у земли нет бликов, а свет на пиксель считается в разы проще.
    const material = groundLook?.ground ?? new THREE.MeshLambertMaterial({ vertexColors: true });
    const ground = stitchedChunks('ground', render.terrain.lod, material, { y: h, colors, normals, skirt: render.terrain.skirt });
    ground.mesh.receiveShadow = true;
    return ground;
  }

  /**
   * Вода: гладь у берега продлевается на сушу (уровень ближайшей воды), а лишнее прячется под землёй.
   * Продлеваем на шаг самого грубого уровня — иначе у редкой сетки гладь не дойдёт до берега.
   */
  function buildWater() {
    const wet = t.water;
    const reach = Math.max(...render.water.lod.map((l) => l.step));
    const wy = spreadWater(t, reach);
    // Клетка рисуется, если все её углы получили уровень и внутри есть настоящая вода.
    const keep = (x0, z0, x1, z1) => {
      for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) if (Number.isNaN(wy[x + z * res])) return false;
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (!Number.isNaN(wet[x + z * res])) return true;
      return false;
    };
    // Твёрдое в воде (валуны, сваи) — вокруг него кольцо пены. Деревья стоят на берегу, им оно не нужно.
    const stones = props
      .filter((p) => kindById.get(p.kind).radius > 0 && waterAt(t, p.x, p.z) !== null)
      .map((p) => ({ x: p.x, z: p.z, r: kindById.get(p.kind).radius * p.scale }));
    const view = createWaterView({
      area, t, ax, ay, az, level: wy, stones,
      look: nature.look,
      quality: render.water,
      math: nature.waterMath,
      falls: fallPoints(area, propsParams.kinds),
      // Трава, мелочь и далёкие объекты в отражении почти не видны, а стоят дорого.
      hide: () => [natureView.group, ...valley.propMeshes.filter((m) => m.userData.far < render.props.far || m.userData.nearest > render.water.reflection.props)],
    });
    const water = stitchedChunks('water', render.water.lod, view.material, { y: wy, keep });
    if (!water) return null;
    view.bind(water.mesh);
    view.paintGround(ground.mesh.material); // песок, галька и водоросли под водой
    // Куски глади — чтобы знать, есть ли вода в кадре и на каком уровне ближайшая: для неё снимается отражение.
    const size = render.terrain.chunk;
    const pieces = [];
    for (let z0 = 0; z0 < res - 1; z0 += size) {
      for (let x0 = 0; x0 < res - 1; x0 += size) {
        const levels = new Map(); // уровень → [x0, z0, x1, z1] в узлах
        for (let z = z0; z <= Math.min(z0 + size, res - 1); z++) {
          for (let x = x0; x <= Math.min(x0 + size, res - 1); x++) {
            const w = wet[x + z * res];
            if (Number.isNaN(w)) continue;
            const b = levels.get(w);
            if (!b) levels.set(w, [x, z, x, z]);
            else (b[0] = Math.min(b[0], x)), (b[1] = Math.min(b[1], z)), (b[2] = Math.max(b[2], x)), (b[3] = Math.max(b[3], z));
          }
        }
        for (const [w, b] of levels) {
          const y = w - ay;
          pieces.push({ y, box: new THREE.Box3(new THREE.Vector3(b[0] * cell - ax, y, b[1] * cell - az), new THREE.Vector3(b[2] * cell - ax, y, b[3] * cell - az)) });
        }
      }
    }
    const until = render.water.reflection.until;
    /** Уровень ближайшей глади в кадре (сцена) или null: воды не видно или она далеко. */
    function levelInView(camera) {
      let best = until;
      let y = null;
      for (const p of pieces) {
        const d = p.box.distanceToPoint(camera.position);
        if (d >= best || !valley.frustum.intersectsBox(p.box)) continue;
        best = d;
        y = p.y;
      }
      return y;
    }
    return { ...water, view, levelInView };
  }

  /** Под натуральной тропой земля красится соседней травой: саму тропу рисует лента (valley-nature.js). */
  const underPaths = nature.paths ? pathGround(area, t, nature.paths) : null;
  const groundLook = nature.ground ? createGroundLook(nature.ground, nature.paths, area, t, underPaths?.surface ?? t.surface, [ax, ay, az]) : null;

  const ground = buildGround();
  const water = buildWater();
  const natureView = createNatureView({
    area,
    t,
    ax,
    ay,
    az,
    heightAt,
    paths: nature.paths ?? null,
    clutter: nature.clutter ?? null,
    groundParams: nature.ground ?? null,
    groundLook,
    colorSurface: underPaths?.surface ?? null,
    models: propModels,
    onPath: underPaths?.onPath ?? null,
    // Мелочь не растёт в домах, стенах и стволах (координаты области).
    blocked: (x, z) => solidNear(x - ax, z - az, 0.15),
    far: render.fog.far,
    cullCell: render.grass.cell,
    seed: propsParams.seed ?? 1,
  });

  return { water, ground, natureView };
}
