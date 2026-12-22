// Долина в песочнице: рельеф из data/area.json + data/terrain.json (тот же генератор, что и
// npm run terrain), вода, цвета поверхностей, объекты из data/props.json (деревья, камни, дома,
// мост, дверь, печать), точки интереса и мини-карта. Сколько рисовать — data/render.json.
// Магия меняет мир по data/effects.json (src/world/effects.ts): лес горит, река замерзает, заросли
// сгорают — ходьба, попадания и объекты это видят; как это выглядит — web/valley-magic.js.
// Враги и бой — data/combat.json (src/world/combat.ts): лагеря на точках области, ИИ ходит по тем же
// правилам шага, что и герой; как враги выглядят — web/valley-enemies.js.
//
// Координаты. В схеме области (x, z) отсчитываются от северо-западного угла. В сцене начало
// координат — точка area.arena (тренировочная площадка), а её высота принята за 0. Поэтому полигон
// с манекенами стоит на ровной земле, и весь его код работает как раньше; маг при этом может уйти
// в любую точку долины.
//
// Скорость (подробнее — docs/world/performance.md). Земля и вода — квадраты с уровнями подробности:
// далёкие рисуются реже, квадраты вне кадра не рисуются вовсе. Объекты — секторами, мелочь пропадает
// вдали. Точки интереса склеены в один меш. Клик ищет землю по карте высот, а не по треугольникам.

import * as THREE from 'three';
import { validateArea } from './world/area.js';
import { expandSettlements } from './world/settlement.js';
import { generateTerrain, heightAt, surfaceAt, waterAt } from './world/terrain.js';
import { indexProps, kindHeight, maxSolidRadius, placeProps, propVariant, solidAt, validateProps } from './world/props.js';
import { greedyReach, makeWalker } from './world/walk.js';
import { createWorldMagic, validateEffects } from './world/effects.js';
import { createMagicView } from './valley-magic.js';
import { createCombat, validateCombat } from './world/combat.js';
import { createEnemyView } from './valley-enemies.js';
import { createCreatureView, createLootView, loadCreatureModels } from './valley-creatures.js';
import { placeCreatures, validateCreatures } from './world/creatures.js';
import { createFauna, validateFauna } from './world/fauna.js';
import { createLoot, validateLoot } from './world/loot.js';
import { makeHumanoid, makeMannequin, mergeColored, meshColor, partsGeometry, UNIT_GEOMETRY, vertexColorMaterial, foliageMaterial, flowMaterial, windTime } from './models.js';
import { placeLabel } from './labels.js';
import { loadPropModels } from './prop-models.js';
import { clutterModelKinds, createNatureView } from './valley-nature.js';
import { pathGround, validatePaths } from './world/paths.js';
import { validateGround } from './world/ground-shade.js';
import { createGroundLook } from './ground-material.js';
import { validateClutter } from './world/clutter.js';
import { fallPoints, spreadWater } from './world/water-look.js';
import { createWaterView } from './valley-water.js';

/** Как выглядят точки интереса из area.json (цвет маркера и подпись типа). */
const POI_STYLE = {
  start: { color: '#2e9e4f', label: 'старт' },
  npc: { color: '#4d7cff', label: 'NPC' },
  enemy: { color: '#c4483f', label: 'враги' },
  puzzle: { color: '#f2b705', label: 'головоломка' },
  landmark: { color: '#e7e9ee', label: 'ориентир' },
};
/** Дальше этого расстояния (м) подписи точек скрываются, чтобы не засорять экран. */
const LABEL_DISTANCE = 90;
/** Размер мини-карты в пикселях холста. */
const MINIMAP_PX = 200;

/** Общая с Unity математика воды (WaterMath.hlsl) — лежит рядом с data. */
async function fetchShader(base, file) {
  const url = `${base.replace(/\/?data\/?$/, '') || '.'}/shaders/${file}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Не удалось загрузить ${url}: ${res.status}`);
  return res.text();
}

async function fetchJson(base, file) {
  const res = await fetch(`${base.replace(/\/$/, '')}/${file}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Не удалось загрузить ${file}: ${res.status}`);
  return res.json();
}

/** Строит рельеф в фоновом потоке; если браузер не умеет модульные воркеры — прямо здесь. */
function buildTerrain(area, params) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' });
    } catch {
      resolve(generateTerrain(area, params));
      return;
    }
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.terrain);
    };
    worker.onerror = () => {
      worker.terminate();
      resolve(generateTerrain(area, params));
    };
    worker.postMessage({ area, params });
  });
}

/**
 * Загружает схему, проверяет её и строит долину. Ошибки данных — понятным текстом.
 * react(a, b) — реакции между метками (findReactions ядра), reactionIds — id реакций для проверки effects.json.
 * enemySpell(chain) — заклинание врага-мага (ядро: cast → enemySpellFrom), pool() — его запас энергии (createCaster).
 */
export async function loadValley(base, { react, reactionIds, enemySpell, pool, defense, guard }) {
  const [rawArea, settlements, params, propsParams, tags, render, effects, combat, paths, clutter, look, waterMath, creatures, loot, groundParams] = await Promise.all([
    fetchJson(base, 'area.json'),
    // Поселения (город Рунгард): зоны, улицы, стены и участки — в мировые координаты, как в npm run terrain.
    fetchJson(base, 'settlements.json').catch(() => null),
    fetchJson(base, 'terrain.json'),
    fetchJson(base, 'props.json'),
    fetchJson(base, 'tags.json'),
    fetchJson(base, 'render.json'),
    fetchJson(base, 'effects.json'),
    fetchJson(base, 'combat.json'),
    // Природа: натуральные тропинки и мелочь под ногами. Нет файла — без них, как раньше.
    fetchJson(base, 'paths.json').catch(() => null),
    fetchJson(base, 'clutter.json').catch(() => null),
    // Вид воды и дна: цвета и числа общие с Unity, формулы — тоже (web/valley-water.js).
    fetchJson(base, 'look.json'),
    fetchShader(base, 'WaterMath.hlsl'),
    // Существа (росолени, мохоспины, модели волков и болотников, мотыльки). Нет файла — без них.
    fetchJson(base, 'creatures.json').catch(() => null),
    // Добыча с павших (src/world/loot.ts). Нет файла — без добычи.
    fetchJson(base, 'loot.json').catch(() => null),
    // Рисунок земли вблизи (ground-material.js). Нет файла — земля гладкая, как раньше.
    fetchJson(base, 'ground.json').catch(() => null),
  ]);
  const area = expandSettlements(rawArea, settlements);
  const known = Object.keys(tags.names);
  const problems = validateArea(area, known);
  if (problems.length) throw new Error('В data/area.json есть ошибки:\n- ' + problems.join('\n- '));
  const propProblems = validateProps(propsParams, area, known);
  if (propProblems.length) throw new Error('В data/props.json есть ошибки:\n- ' + propProblems.join('\n- '));
  const effectProblems = validateEffects(effects, reactionIds, known, propsParams);
  if (effectProblems.length) throw new Error('В data/effects.json есть ошибки:\n- ' + effectProblems.join('\n- '));
  const combatProblems = validateCombat(combat, area, new Set(known));
  if (combatProblems.length) throw new Error('В data/combat.json есть ошибки:\n- ' + combatProblems.join('\n- '));
  const pathProblems = paths ? validatePaths(paths, area) : [];
  if (pathProblems.length) throw new Error('В data/paths.json есть ошибки:\n- ' + pathProblems.join('\n- '));
  const clutterProblems = clutter ? validateClutter(clutter, area) : [];
  if (clutterProblems.length) throw new Error('В data/clutter.json есть ошибки:\n- ' + clutterProblems.join('\n- '));
  const groundProblems = groundParams ? validateGround(groundParams, area) : [];
  if (groundProblems.length) throw new Error('В data/ground.json есть ошибки:\n- ' + groundProblems.join('\n- '));
  const creatureProblems = creatures ? validateCreatures(creatures, area, propsParams) : [];
  if (creatureProblems.length) throw new Error('В data/creatures.json есть ошибки:\n- ' + creatureProblems.join('\n- '));
  if (creatures?.behavior) {
    const lootTables = new Set(Object.keys(loot?.tables ?? {}));
    // Без loot.json таблицы добычи не проверяем: существа живут, но ничего не роняют.
    const faunaProblems = validateFauna(creatures.behavior, creatures.species, new Set(known), loot ? lootTables : new Set(Object.values(creatures.behavior.species).map((b) => b.loot)));
    if (faunaProblems.length) throw new Error('В data/creatures.json → behavior есть ошибки:\n- ' + faunaProblems.join('\n- '));
  }
  const lootProblems = loot ? validateLoot(loot, [...combat.enemies.map((e) => e.id), ...Object.values(creatures?.behavior?.species ?? {}).map((b) => b.loot)]) : [];
  if (lootProblems.length) throw new Error('В data/loot.json есть ошибки:\n- ' + lootProblems.join('\n- '));
  // Модели объектов (webModel в props.json) грузятся, пока строится рельеф. Папка art/models лежит рядом с data.
  const artBase = `${base.replace(/\/?data\/?$/, '') || '.'}/art/models`;
  const [terrain, propModels, creatureModels] = await Promise.all([
    buildTerrain(area, params),
    loadPropModels(artBase, [...propsParams.kinds, ...clutterModelKinds(clutter)]),
    creatures ? loadCreatureModels(artBase, creatures) : null,
  ]);
  return createValley(area, params, terrain, propsParams, render, effects, react, { data: combat, enemySpell, pool, defense, guard }, propModels, { paths, clutter, look, waterMath, ground: groundParams }, creatures && creatureModels && { data: creatures, models: creatureModels, loot });
}

/** Псевдослучайный разброс 0..1 для оттенка травы — чтобы земля не была плоской заливкой. */
const speckle = (ix, iz) => {
  const s = Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** Узлы сетки от a до b с шагом step; последний — ровно b. */
function span(a, b, step) {
  const out = [];
  for (let i = a; i < b; i += step) out.push(i);
  out.push(b);
  return out;
}

/** Статичный объект: матрицу считаем один раз, а не каждый кадр. */
function freeze(o) {
  o.updateMatrix();
  o.matrixAutoUpdate = false;
  return o;
}

function createValley(area, params, t, propsParams, render, effects, react, combatSetup, propModels = new Map(), nature = {}, creatureSetup = null) {
  const anchor = area.points.find((p) => p.id === area.arena) ?? area.points.find((p) => p.kind === 'start');
  const [ax, az] = anchor.pos;
  const ay = heightAt(t, ax, az);
  const { res, cell } = t;

  // ---------- перевод координат ----------
  const toArea = (x, z) => [x + ax, z + az];
  const toLocal = ([x, z]) => new THREE.Vector3(x - ax, 0, z - az);
  const groundAt = (x, z) => heightAt(t, x + ax, z + az) - ay;
  const waterLevelAt = (x, z) => {
    const w = waterAt(t, x + ax, z + az);
    return w === null ? null : w - ay;
  };
  /** Верх: вода, если она есть, иначе земля. */
  const topAt = (x, z) => Math.max(groundAt(x, z), waterLevelAt(x, z) ?? -Infinity);
  const surfaceOf = (x, z) => area.surfaces[surfaceAt(t, x + ax, z + az)];

  // ---------- земля и вода: квадраты с уровнями подробности, сшитые в один меш ----------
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
      hide: () => [natureView.group, ...propMeshes.filter((m) => m.userData.far < render.props.far || m.userData.nearest > render.water.reflection.props)],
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
        if (d >= best || !frustum.intersectsBox(p.box)) continue;
        best = d;
        y = p.y;
      }
      return y;
    }
    return { ...water, view, levelInView };
  }

  // ---------- объекты: деревья, камни, дома, объекты на точках (data/props.json) ----------
  const props = placeProps(area, t, propsParams);
  const kindById = new Map(propsParams.kinds.map((k) => [k.id, k]));
  const kindTop = new Map(propsParams.kinds.map((k) => [k.id, kindHeight(k)]));
  const propIndex = indexProps(props);
  const propReach = maxSolidRadius(propsParams);
  /** Магия в мире: состояния земли и объектов (горит, лёд, сгорело), их время и распространение. */
  // climb.tag — магия, дающая эту метку (лоза, груда камней), меняет ходьбу.
  const magic = createWorldMagic(area, t, props, propsParams, effects, react, [params.climb.tag]);
  const kindOf = (p) => magic.kindOf(p);
  /** InstancedMesh объектов — по одному на вид. */
  const propMeshes = [];

  /**
   * Вид объекта — одна склеенная геометрия (3D-модель из webModel или фигуры с цветом в вершинах) и один InstancedMesh на все
   * экземпляры: вид рисуется одним вызовом. Какие экземпляры рисовать, решает cullProps.
   * Уровни подробности (props.json → webLods: дом вблизи, упрощённый, коробка вдали) — свой InstancedMesh на уровень,
   * у каждого — промежуток расстояний [near, until): экземпляр рисует тот уровень, в чей промежуток он попал.
   * Тень отбрасывают высокие твёрдые виды (render.shadow.casterHeight, radius > 0).
   */
  function buildProps() {
    const g = new THREE.Group();
    g.name = 'props';
    const { far, smallHeight, smallFar } = render.props;
    // Вид → его объекты. Плюс «запасные» меши для видов, в которые объекты превращаются от магии
    // (props.json → becomes: дерево → пень): в них те же места, но видны только превращённые.
    // Вариант модели (сосна высокая, кривая, молодая) — свой меш: объект берёт вариант по своему месту.
    const byKind = new Map();
    const add = (key, kindId, p, alt) => {
      const n = propModels.get(kindId)?.length ?? 1;
      const variant = propVariant(p, n);
      key = `${key}#${variant}`;
      let g = byKind.get(key);
      if (!g) byKind.set(key, (g = { kindId, variant, list: [], alt }));
      g.list.push(p);
    };
    for (const p of props) add(p.kind, p.kind, p, false);
    for (const p of props) {
      for (const to of new Set(Object.values(kindById.get(p.kind).becomes ?? {}))) if (to) add(`→${to}`, to, p, true);
    }
    const units = {};
    const unit = (shape) => (units[shape] ??= UNIT_GEOMETRY[shape]());
    // Вид → уровни подробности [{ geometry, map, from }]: из моделей, а нет моделей — фигуры одним уровнем.
    const levelsByKind = new Map();
    const kindLevels = (kind, variant) => {
      const models = propModels.get(kind.id);
      if (models) return models[variant] ?? models[0];
      if (!levelsByKind.has(kind.id)) levelsByKind.set(kind.id, [{ geometry: partsGeometry(kind.parts, unit), map: null, from: 0 }]);
      return levelsByKind.get(kind.id);
    };
    const material = vertexColorMaterial();
    // Модели с текстурой (атлас набора зданий): один материал на текстуру — все дома с атласом одним материалом.
    const textured = new Map();
    // Природа (атлас листвы) — свой материал: вырез по альфе и ветер (foliageMaterial), тоже один на атлас.
    const fallMaterial = (map) => {
      const m = flowMaterial(map);
      water?.view.paintFall(m); // струи разной скорости — valley-water.js
      return m;
    };
    const materialFor = (map, foliage, flow) => {
      if (!map) return material;
      const key = flow ? `flow:${map.uuid}` : foliage ? `foliage:${map.uuid}` : map.uuid;
      if (!textured.has(key)) textured.set(key, flow ? fallMaterial(map) : foliage ? foliageMaterial(map) : new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide }));
      return textured.get(key);
    };
    const offset = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const at = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const tint = new THREE.Color();
    let n = 0;
    for (const { kindId, variant, list, alt } of byKind.values()) {
      const kind = kindById.get(kindId);
      const levels = kindLevels(kind, variant);
      const tintBase = n; // оттенок экземпляра — один на всех уровнях, иначе дом меняет цвет при смене уровня
      n += list.length;
      // Слои уровня: сама модель и, если есть, бегущая вода (водопад) — своим мешем поверх.
      const layers = levels.flatMap((l, level) => [{ ...l, level }, ...(l.water ? [{ ...l.water, from: l.from, level, flow: true }] : [])]);
      layers.forEach(({ geometry: geo, map, foliage, from, level, flow }) => {
        const mesh = new THREE.InstancedMesh(geo, materialFor(map, foliage, flow), list.length);
        if (flow) mesh.renderOrder = 1; // после глади реки: полотно висит перед ней
        // Сфера вокруг экземпляра — для проверки «в кадре ли он». Модель «как сделана» (modelFit: origin) может
        // стоять не серединой над точкой (кузня с навесом), поэтому центр сферы — свой у модели, с поворотом.
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const bs = geo.boundingSphere;
        const spheres = list.map((p) => {
          offset.copy(bs.center).multiplyScalar(p.scale).applyAxisAngle(up, p.rot);
          return { x: p.x - ax + offset.x, y: p.y - ay + offset.y, z: p.z - az + offset.z, r: bs.radius * p.scale };
        });
        list.forEach((p, i) => {
          q.setFromAxisAngle(up, p.rot);
          m.compose(at.set(p.x - ax, p.y - ay, p.z - az), q, scale.setScalar(p.scale));
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, tint.setScalar(0.88 + speckle(tintBase + i, 7) * 0.22));
        });
        const height = kindTop.get(kind.id);
        // Тень — только от высокого и твёрдого (radius > 0): тростник и кусты тень почти не дают.
        mesh.castShadow = height >= render.shadow.casterHeight && kind.radius > 0;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere(); // по всем экземплярам — для луча клика
        mesh.frustumCulled = false; // отбор — свой, по экземплярам (cullProps)
        mesh.userData = {
          props: list, // клик по объекту → точка у его основания (propBase)
          spheres,
          far: height < smallHeight ? smallFar : far,
          // Уровень подробности: рисует экземпляры от near до until метров (от камеры до точки объекта).
          near: from,
          until: levels[level + 1]?.from ?? Infinity,
          all: { matrix: mesh.instanceMatrix.array.slice(), color: mesh.instanceColor.array.slice() },
          slots: Int32Array.from(list, (_, i) => i), // ячейка буфера → номер экземпляра в list
          tinted: new Uint8Array(list.length), // в ячейке лежит цвет состояния (горит, лёд) — при смене переписать
          kindId,
          alt, // запасной меш: рисует только объекты, которые магия превратила в этот вид
        };
        if (alt) mesh.count = 0;
        propMeshes.push(freeze(mesh));
        g.add(mesh);
      });
    }
    for (const geo of Object.values(units)) geo.dispose();
    return freeze(g);
  }

  const frustum = new THREE.Frustum();
  const projView = new THREE.Matrix4();
  const lastCam = { pos: new THREE.Vector3(NaN, 0, 0), quat: new THREE.Quaternion(), player: new THREE.Vector3(), props: -1, mirror: null };
  const stateColors = effects.states.map((s) => new THREE.Color(s.color));
  const sphere = new THREE.Sphere();

  /**
   * Какие экземпляры рисовать: в кадре камеры и не дальше дальности вида (far/smallFar) — плюс те,
   * что рядом с магом и отбрасывают тень (тень от дерева за спиной камеры видна в кадре).
   * Отобранные переписываются в начало буфера, mesh.count — сколько их. Пересчёт — только когда
   * камера или маг сдвинулись: на месте кадр берёт прошлый отбор.
   */
  function cullProps(camera, playerPos) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // Вода в кадре отражает и то, что само в кадр не попало (верхушки деревьев над экраном).
    const mirrorY = render.water.reflection.enabled ? (water?.levelInView(camera) ?? null) : null;
    water?.view.setLevel(mirrorY);
    const moved =
      lastCam.mirror !== mirrorY ||
      lastCam.pos.distanceTo(camera.position) > 0.25 ||
      lastCam.quat.angleTo(camera.quaternion) > 0.01 ||
      lastCam.player.distanceTo(playerPos) > 0.5 ||
      lastCam.props !== magic.propVersion; // магия изменила объекты: сгорели, замёрзли, вернулись
    if (!moved) return;
    lastCam.pos.copy(camera.position);
    lastCam.quat.copy(camera.quaternion);
    lastCam.player.copy(playerPos);
    lastCam.props = magic.propVersion;
    lastCam.mirror = mirrorY;
    const shadowReach = render.shadow.radius * 1.5;
    // Пока магия ничего не изменила (почти всегда), вид объекта не спрашиваем: запасные меши пусты.
    const changed = magic.activeProps.size > 0;
    for (const mesh of propMeshes) {
      const { spheres, far, all, slots, tinted, kindId, alt, props: list, near, until } = mesh.userData;
      const lods = near > 0 || until < Infinity;
      const mat = mesh.instanceMatrix.array;
      const col = mesh.instanceColor.array;
      let n = 0;
      let nearest = Infinity;
      for (let i = 0; i < spheres.length; i++) {
        if (alt && !changed) break;
        let state = null;
        if (changed) {
          const now = magic.kindOf(list[i]);
          if (!now || now.id !== kindId) continue; // сгорело, раскололось или стало другим видом
          state = magic.propState(list[i]);
        }
        if (lods) {
          // Не свой уровень подробности — экземпляр рисует соседний меш того же вида.
          const p = list[i];
          const dl = Math.hypot(p.x - ax - camera.position.x, p.y - ay - camera.position.y, p.z - az - camera.position.z);
          if (dl < near || dl >= until) continue;
        }
        const s = spheres[i];
        sphere.center.set(s.x, s.y, s.z);
        sphere.radius = s.r;
        const d = sphere.center.distanceTo(camera.position) - s.r;
        let inView = d < far && frustum.intersectsSphere(sphere);
        if (!inView && mirrorY !== null && d < render.water.reflection.props && far >= render.props.far) {
          sphere.center.y = 2 * mirrorY - s.y;
          inView = frustum.intersectsSphere(sphere);
        }
        const castsHere = mesh.castShadow && Math.hypot(s.x - playerPos.x, s.z - playerPos.z) - s.r < shadowReach;
        if (!inView && !castsHere) continue;
        if (d < nearest) nearest = d;
        if (slots[n] !== i || state || tinted[n]) {
          // В ячейке n лежал другой экземпляр (или цвет состояния) — переписываем.
          mat.set(all.matrix.subarray(i * 16, i * 16 + 16), n * 16);
          col.set(all.color.subarray(i * 3, i * 3 + 3), n * 3);
          if (state) {
            // Цвет состояния поверх своего: горящее дерево рыжее, замёрзшее — белёсое.
            const c = stateColors[effects.states.indexOf(state)];
            col[n * 3] = col[n * 3] * 0.4 + c.r * 0.6;
            col[n * 3 + 1] = col[n * 3 + 1] * 0.4 + c.g * 0.6;
            col[n * 3 + 2] = col[n * 3 + 2] * 0.4 + c.b * 0.6;
          }
          slots[n] = i;
          tinted[n] = state ? 1 : 0;
        }
        n++;
      }
      mesh.count = n;
      mesh.userData.nearest = nearest; // дальние меши не отражаются (valley-water.js)
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }

  /** «Твёрдый» объект (ствол, валун, стена) ближе extra к локальной точке — или null. */
  const solidNear = (x, z, extra) => solidAt(propIndex, kindById, x + ax, z + az, extra, propReach, kindOf);

  /** Снаряд в точке pos упёрся в ствол или стену (ниже верха объекта)? Сгоревшие заросли не держат. */
  function blocksShot(pos) {
    const p = solidNear(pos.x, pos.z, 0.15);
    return !!p && pos.y < p.y - ay + kindTop.get(kindOf(p).id) * p.scale;
  }

  /**
   * Заклинание попало в землю или объект в локальной точке: мир меняется (src/world/effects.ts).
   * dir — откуда летело (от мага к точке): по нему ложится «стена». harm — есть ли среди действий вред.
   * Возвращает отчёт: во что попали, реакции, что изменилось. null — заклинание пустое.
   */
  function castAt(result, harm, pos, dir, now) {
    // Заклинание приносит готовый след (src/spell/scene.ts → impact).
    const impact = result.impact;
    if (!impact) return null;
    return magic.cast(impact, [pos.x + ax, pos.z + az], [dir.x, dir.z], now);
  }

  /** Удар оружием по объектам перед магом (заросли рубятся, пламенный клинок поджигает). */
  function strikeAt(pos, dir, reach, arc, hit, now) {
    return magic.strike([pos.x + ax, pos.z + az], [dir.x, dir.z], reach, arc, hit, now);
  }

  /** Клик попал в объект: точка у его основания (локальные координаты). */
  function propBase(mesh, instanceId) {
    const p = mesh.userData.props?.[mesh.userData.slots[instanceId]];
    return p ? new THREE.Vector3(p.x - ax, p.y - ay, p.z - az) : null;
  }

  /**
   * Луч (клик мышью) → первая точка на земле или воде, или null. Идём по лучу шагом в клетку сетки
   * и уточняем делением пополам: это сотни чтений карты высот вместо проверки полумиллиона треугольников.
   */
  function rayGround(origin, dir, maxDist) {
    const p = new THREE.Vector3();
    const under = (d) => (p.copy(origin).addScaledVector(dir, d), p.y <= topAt(p.x, p.z));
    let prev = 0;
    for (let d = 0; d <= maxDist; d += cell) {
      if (under(d)) {
        let [lo, hi] = [prev, d];
        for (let k = 0; k < 12; k++) {
          const mid = (lo + hi) / 2;
          if (under(mid)) hi = mid;
          else lo = mid;
        }
        under(hi);
        return p;
      }
      prev = d;
    }
    return null;
  }

  // ---------- точки интереса ----------
  function buildMarker(p) {
    const style = POI_STYLE[p.kind] ?? POI_STYLE.landmark;
    if (p.kind === 'npc') {
      const m = makeHumanoid(new THREE.Color(style.color).getHex());
      return { object: m.group, labelY: 2.6 };
    }
    if (p.kind === 'enemy') {
      const m = makeMannequin();
      m.mat.color.set(style.color);
      return { object: m.group, labelY: 2.5 };
    }
    if (p.kind === 'puzzle') {
      // Рунный камень: место головоломки.
      const stone = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 1.8, 0.35),
        new THREE.MeshLambertMaterial({ color: '#5a5248', emissive: style.color, emissiveIntensity: 0.35 }),
      );
      stone.position.y = 0.9;
      const g = new THREE.Group();
      g.add(stone);
      return { object: g, labelY: 2.4 };
    }
    // Ориентир и старт: шест с флажком.
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2), new THREE.MeshLambertMaterial({ color: '#d8d2c4' }));
    pole.position.y = 1.6;
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.04), new THREE.MeshLambertMaterial({ color: style.color, emissive: style.color, emissiveIntensity: 0.2 }));
    flag.position.set(0.42, 2.9, 0);
    g.add(pole, flag);
    return { object: g, labelY: 3.5 };
  }

  const pois = [];
  const markerMaterial = vertexColorMaterial();
  /**
   * Маркер не двигается, поэтому склеивается в один меш: был бы десяток вызовов отрисовки на NPC
   * (и столько же в тень), стал один. Склеиваем по точке, а не все вместе: маркер вне кадра
   * или вне квадрата теней тогда просто не рисуется.
   */
  function bakeMarker(object) {
    object.updateMatrixWorld(true);
    const items = [];
    object.traverse((o) => {
      if (o.isMesh) items.push({ geometry: o.geometry, matrix: o.matrixWorld, color: meshColor(o) });
    });
    const merged = freeze(new THREE.Mesh(mergeColored(items), markerMaterial));
    merged.castShadow = merged.receiveShadow = true;
    object.traverse((o) => o.isMesh && o.geometry.dispose());
    return merged;
  }

  function buildPois(group, labelsEl) {
    for (const p of area.points) {
      const pos = toLocal(p.pos);
      pos.y = topAt(pos.x, pos.z);
      // Посреди полигона маркер не ставим — только подпись; у точки с model вместо маркера её объект.
      const isArena = p.id === area.arena;
      const marker = isArena
        ? { object: null, labelY: 0.5 }
        : p.model
          ? { object: null, labelY: Math.min(6, kindTop.get(p.model) ?? 2) + 0.8 }
          : buildMarker(p);
      if (marker.object) {
        marker.object.position.copy(pos);
        marker.object.rotation.y = Math.atan2(-pos.x, -pos.z); // лицом к центру области
        group.add(bakeMarker(marker.object));
      }
      const style = POI_STYLE[p.kind] ?? POI_STYLE.landmark;
      const el = document.createElement('div');
      el.className = `poi poi-${p.kind}`;
      el.style.setProperty('--c', style.color);
      el.innerHTML = '<b></b><span></span>';
      el.querySelector('b').textContent = p.name;
      el.querySelector('span').textContent =
        p.kind === 'puzzle' ? `${style.label} · ${p.solutions?.length ?? 0} решения` : style.label;
      el.title = [p.note, ...(p.solutions ?? []).map((s) => `• ${s.text}${s.chain ? ` — ${s.chain}` : ''}`)].filter(Boolean).join('\n');
      labelsEl.appendChild(el);
      pois.push({ point: p, pos, labelY: marker.labelY, el, opacity: -1 });
    }
  }

  // ---------- проходимость ----------
  /**
   * Можно ли шагнуть из from в to (локальные координаты). Правило одно на песочницу и проверку маршрутов
   * (npm run walk) — src/world/walk.ts: край области, стволы и стены, глубина брода, уклон вверх.
   */
  const walker = makeWalker(area, t, params, props, propsParams, magic);
  // Шагает герой: лазает, а в прыжке (airborne) берёт уступ до jump.height. Враги ходят по walker сами.
  const canStep = (from, to, airborne = false) => walker.canStep(from.x + ax, from.z + az, to.x + ax, to.z + az, true, airborne);

  // ---------- подписи ----------
  const tmp = new THREE.Vector3();
  function updateLabels(project, playerPos) {
    for (const p of pois) {
      const d = p.pos.distanceTo(playerPos);
      if (d > LABEL_DISTANCE) {
        placeLabel(p.el, 0, 0, false);
        continue;
      }
      const [x, y, vis] = project(tmp.copy(p.pos).setY(p.pos.y + p.labelY));
      placeLabel(p.el, x, y, vis);
      const opacity = Math.round(Math.min(1, 1.6 - d / LABEL_DISTANCE) * 20) / 20;
      if (opacity !== p.opacity) p.el.style.opacity = String((p.opacity = opacity));
    }
  }

  // ---------- мини-карта ----------
  /** Подложка: цвет поверхности с тенью рельефа, вода, точки интереса. Рисуется один раз. */
  function drawMinimapBase() {
    const c = document.createElement('canvas');
    c.width = c.height = MINIMAP_PX;
    const g = c.getContext('2d');
    const img = g.createImageData(MINIMAP_PX, MINIMAP_PX);
    const k = area.size / MINIMAP_PX;
    // Цвета three.js в линейном пространстве — переводим обратно в sRGB для холста (один раз на поверхность).
    const srgb = area.surfaces.map((s) => new THREE.Color(s.color).convertLinearToSRGB());
    const waterSrgb = new THREE.Color(area.surfaces.find((s) => s.id === 'water')?.color ?? '#3d7fc0').convertLinearToSRGB();
    for (let py = 0; py < MINIMAP_PX; py++) {
      for (let px = 0; px < MINIMAP_PX; px++) {
        const u = (px + 0.5) * k;
        const v = (py + 0.5) * k;
        // Тень: склоны на северо-запад светлее.
        const shade = 0.75 + (heightAt(t, u - k, v - k) - heightAt(t, u + k, v + k)) * 0.06;
        const col = waterAt(t, u, v) !== null ? waterSrgb : srgb[surfaceAt(t, u, v)];
        const o = (px + py * MINIMAP_PX) * 4;
        const f = Math.max(0.4, Math.min(1.3, shade));
        img.data[o] = Math.min(255, col.r * 255 * f);
        img.data[o + 1] = Math.min(255, col.g * 255 * f);
        img.data[o + 2] = Math.min(255, col.b * 255 * f);
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // Объекты: деревья и камни — тёмные крапинки, дома и объекты на точках — квадратики своего цвета.
    for (const p of props) {
      const kind = kindById.get(p.kind);
      if (p.from === 'scatter') {
        if (kind.radius <= 0) continue;
        g.fillStyle = '#00000038';
        g.fillRect(p.x / k - 0.75, p.z / k - 0.75, 1.5, 1.5);
      } else {
        g.fillStyle = kind.parts[kind.parts.length > 1 ? 1 : 0].color;
        g.fillRect(p.x / k - 1.5, p.z / k - 1.5, 3, 3);
      }
    }
    for (const p of area.points) {
      g.fillStyle = (POI_STYLE[p.kind] ?? POI_STYLE.landmark).color;
      g.strokeStyle = '#000000aa';
      g.beginPath();
      g.arc(p.pos[0] / k, p.pos[1] / k, 3, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    return c;
  }

  /** Подключает мини-карту к холсту. Клик по карте — onPick(локальная точка). */
  function attachMinimap(canvas, onPick) {
    canvas.width = canvas.height = MINIMAP_PX;
    const base = drawMinimapBase();
    const g = canvas.getContext('2d');
    const k = area.size / MINIMAP_PX;
    canvas.addEventListener('click', (ev) => {
      const r = canvas.getBoundingClientRect();
      const u = ((ev.clientX - r.left) / r.width) * area.size;
      const v = ((ev.clientY - r.top) / r.height) * area.size;
      onPick?.(toLocal([u, v]));
    });
    let drawn = '';
    return {
      /** Перерисовка — только если стрелка мага заметно сдвинулась или повернулась. */
      update(playerPos, yaw) {
        const [u, v] = toArea(playerPos.x, playerPos.z);
        const key = `${Math.round(u / k * 2)},${Math.round(v / k * 2)},${Math.round(yaw * 30)}`;
        if (key === drawn) return;
        drawn = key;
        g.drawImage(base, 0, 0);
        g.save();
        g.translate(u / k, v / k);
        g.rotate(-yaw);
        g.fillStyle = '#ffffff';
        g.strokeStyle = '#000000';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(0, -7);
        g.lineTo(5, 5);
        g.lineTo(0, 2);
        g.lineTo(-5, 5);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      },
    };
  }

  const group = new THREE.Group();
  const underPaths = nature.paths ? pathGround(area, t, nature.paths) : null;
  const groundLook = nature.ground ? createGroundLook(nature.ground, nature.paths, area, t, underPaths?.surface ?? t.surface, [ax, ay, az]) : null;
  const ground = buildGround();
  const water = buildWater();
  group.add(ground.mesh);
  if (water) group.add(water.mesh);
  group.add(buildProps());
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
    seed: propsParams.seed ?? 1,
  });
  group.add(natureView.group);
  const magicView = createMagicView(magic, {
    ax,
    az,
    ay,
    topAt: (x, z) => Math.max(heightAt(t, x, z), waterAt(t, x, z) ?? -Infinity),
    propTop: (p) => (kindTop.get(kindOf(p)?.id ?? p.kind) ?? 1) * p.scale,
    quality: render.magic,
  });
  group.add(magicView.group);

  // ---------- мирные существа: жизнь (src/world/fauna.ts) и добыча (src/world/loot.ts) ----------
  // Ядро считает в координатах области, как бой. Час дня — ?hour= (0–24, по умолчанию полдень: свет в долине
  // не меняется, и ночь была бы видна только по оленям); ?day=N — сутки за N минут, начиная с ?hour=.
  // ?hunt=1 — стадо оленей ставится рядом с логовом волков, и стая быстро голодает: так видно охоту
  // (в долине волкам до стад не дойти — docs/world/creature-behavior.md).
  const query = new URLSearchParams(globalThis.location?.search ?? '');
  const startHour = Number(query.get('hour') ?? 12) || 0;
  const dayMinutes = Number(query.get('day') ?? 0);
  const hourAt = (t) => (dayMinutes > 0 ? (startHour + (t / 60 / dayMinutes) * 24) % 24 : startHour);
  const places = creatureSetup ? placeCreatures(area, t, props, propsParams, creatureSetup.data) : null;
  const behavior = creatureSetup?.data.behavior ?? null;
  let combatData = combatSetup.data;
  if (places && behavior && query.has('hunt')) combatData = huntDemo(places, combatData, area, walker);
  const fauna = places && behavior ? createFauna(places.creatures, places.swarms, behavior, combatData.states, walker, creatureSetup.data.seed) : null;
  const loot = fauna && creatureSetup.loot ? createLoot(creatureSetup.loot) : null;
  /** События существ и добычи с прошлого кадра: забирает сцена (wild.drain). */
  const wildEvents = [];

  // ---------- враги и бой ----------
  const combat = createCombat(area, combatData, walker, {
    // Волки охотятся на оленей (enemies.ts → hunt): добыча — из fauna, укус — fauna.hurt.
    wild: fauna
      ? {
          prey: (now) => fauna.prey(now),
          night: () => fauna.night,
          bite: (id, damage, fx, fz, now) => {
            const a = fauna.byId(id);
            if (a) wildEvents.push(...fauna.hurt(a, damage, fx, fz, now, 'predator'));
          },
        }
      : undefined,
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: combatSetup.enemySpell,
    pool: combatSetup.pool,
    react,
    // Защита героя (src/world/defense.ts): рывок, блок, парирование, броня; guard — оружие в руке.
    defense: combatSetup.defense,
    guard: combatSetup.guard,
  });
  /** Где стоит тот, кто ходит: земля, а на льду и корнях — гладь воды. */
  const standY = (x, z) => (magic.holdsAt(x + ax, z + az) ? topAt(x, z) : groundAt(x, z));
  const enemyView = createEnemyView(combat, { ax, az, groundAt: standY, far: render.enemies.far });
  group.add(enemyView.group);

  // ---------- существа ----------
  // Мирные — по data/creatures.json (src/world/creatures.ts), врагам с моделью — модель поверх их сущности:
  // фигуры-заглушки остаются невидимыми, по ним целится клик.
  let creatureView = null;
  let lootView = null;
  if (creatureSetup) {
    creatureView = createCreatureView({
      places,
      models: creatureSetup.models,
      enemies: enemyView.entities,
      data: creatureSetup.data,
      fauna,
      ax,
      az,
      groundAt: standY,
      far: render.enemies.far,
      corpse: combatSetup.data.ai.corpse,
    });
    const unseen = new THREE.MeshBasicMaterial({ visible: false });
    for (const m of enemyView.meshes) {
      if (!m.userData.entities.every((e) => creatureView.modeled.has(e))) continue;
      m.material = unseen;
      m.castShadow = false;
    }
    group.add(creatureView.group);
  }
  if (loot) {
    lootView = createLootView({ loot, ax, az, groundAt: standY });
    group.add(lootView.group);
  }
  /** Хищники для оленей — живые охотники (у вида есть hunt). */
  const hunters = combat.enemies.list.filter((e) => e.type.hunt);
  const predators = [];
  const faunaView = { hero: { x: 0, z: 0, alive: true, hidden: 1 }, predators, hour: 12 };
  let lastUpdate = 0;

  return {
    area,
    params,
    render,
    magic,
    /** Где стоит герой: земля, а на льду и корнях над водой — гладь. */
    groundAt: standY,
    /** Бой (src/world/combat.ts) и враги на экране (valley-enemies.js). Координаты боя — области. */
    combat,
    enemyView,
    /** Существа на экране (valley-creatures.js) или null, если нет data/creatures.json или моделей. */
    creatureView,
    /**
     * Мирные существа и добыча или null: fauna и loot — ядро, animals — существа с узлами сцены (цели),
     * drain() — события с прошлого кадра (ранен, пал, подобрал…), hour() — час дня сейчас.
     */
    wild: fauna
      ? {
          fauna,
          loot,
          animals: creatureView?.animals ?? [],
          drain: () => wildEvents.splice(0),
          hour: () => faunaView.hour,
        }
      : null,
    /** Точка сцены → координаты области ([x, z]) и обратно (Vector3 на нулевой высоте). */
    toArea,
    toLocal,
    /** Ближайшее к точке области [x, z] место, где можно стоять (по спирали до 15 м), — в координатах сцены. */
    standNear([x, z]) {
      for (let r = 0; r <= 15; r += 0.5) {
        const n = Math.max(1, Math.ceil((2 * Math.PI * r) / 0.5));
        for (let i = 0; i < n; i++) {
          const px = x + Math.cos((i / n) * Math.PI * 2) * r;
          const pz = z + Math.sin((i / n) * Math.PI * 2) * r;
          if (walker.canStand(px, pz)) return toLocal([px, pz]);
        }
      }
      return toLocal([x, z]);
    },
    waterLevelAt,
    topAt,
    surfaceAt: surfaceOf,
    /** Состояние места от магии (горит, лёд…) или null; метки места с учётом состояния. */
    stateAt: (x, z) => magic.stateAt(x + ax, z + az),
    tagsAt: (x, z) => magic.tagsAt(x + ax, z + az),
    canStep,
    castAt,
    strikeAt,
    blocksShot,
    propBase,
    rayGround,
    /** Объекты, по которым можно кликнуть (виды, у которых сейчас что-то в кадре). */
    pickableProps: () => propMeshes.filter((m) => m.visible),
    /** Каждый кадр, до отрисовки: время мира, подробность земли и воды, какие объекты рисовать. t — секунды. */
    update(camera, playerPos, t) {
      const dt = Math.min(0.1, t - lastUpdate);
      lastUpdate = t;
      magic.tick(t);
      magicView.update(t, dt);
      windTime.value = t; // ветер в листве и траве
      enemyView.update(t, dt, camera.position);
      if (fauna) {
        // Жизнь существ: герой — по координатам области, хищники — живые волки.
        const hero = faunaView.hero;
        if (playerPos) [hero.x, hero.z] = toArea(playerPos.x, playerPos.z);
        hero.alive = !!playerPos && combat.hero.alive;
        hero.hidden = combat.hero.status.hidden;
        predators.length = 0;
        for (const e of hunters) if (e.mode !== 'dead') predators.push(e);
        faunaView.hour = hourAt(t);
        wildEvents.push(...fauna.update(t, dt, faunaView));
        if (loot) wildEvents.push(...loot.update(t, hero.x, hero.z, hero.alive));
      }
      creatureView?.update(t, dt, camera.position);
      lootView?.update(t);
      ground.update(camera.position);
      water?.update(camera.position);
      water?.view.update(t, camera.position, playerPos, (waterLevelAt(playerPos.x, playerPos.z) ?? -Infinity) - playerPos.y);
      natureView.update(camera.position);
      cullProps(camera, playerPos);
    },
    /** Мир как был: огонь погас, лёд растаял, заросли на месте. */
    resetMagic: () => magic.reset(),
    updateLabels,
    attachMinimap,
    /** Добавить долину в сцену; подписи точек — в labelsEl. */
    attach(scene, labelsEl) {
      scene.add(group);
      buildPois(group, labelsEl);
    },
    /**
     * Локальная позиция точки из area.json (на земле или на воде). Если на точке стоит объект —
     * место в паре метров перед ним (по его повороту), чтобы герой не оказался внутри двери или печати.
     */
    pointPos(id) {
      const p = area.points.find((q) => q.id === id);
      if (!p) return null;
      const pos = toLocal(p.pos);
      const kind = p.model && kindById.get(p.model);
      if (kind) {
        const rot = ((p.rot ?? 0) * Math.PI) / 180;
        const d = kind.radius + 3;
        pos.x += Math.sin(rot) * d;
        pos.z += Math.cos(rot) * d;
      }
      pos.y = topAt(pos.x, pos.z);
      return pos;
    },
  };
}

/**
 * ?hunt=1: показать охоту. Стадо оленей переезжает в ~140 м от логова волков (туда, куда волк дойдёт без
 * поиска дороги), стая голодает раз в 5–10 с. Данные боя копируются — файлы не меняются.
 */
function huntDemo(places, combatData, area, walker) {
  const den = area.points.find((p) => p.id === 'wolves')?.pos;
  const deer = places.creatures.filter((c) => c.species === 'deer');
  if (!den || !deer.length) return combatData;
  let spot = null;
  for (let r = 140; r >= 60 && !spot; r -= 20) {
    for (let a = 0; a < Math.PI * 2 && !spot; a += 0.05) {
      const x = den[0] + Math.cos(a) * r;
      const z = den[1] + Math.sin(a) * r;
      if (walker.canStand(x, z) && greedyReach(walker, den[0], den[1], x, z)) spot = [x, z];
    }
  }
  if (!spot) {
    console.warn('?hunt=1: у логова волков нет места, куда волк дойдёт без поиска дороги.');
    return combatData;
  }
  const herd = deer[0].herd;
  const [lx, lz] = [deer[0].x, deer[0].z];
  for (const c of places.creatures) {
    if (c.herd !== herd) continue;
    c.x = spot[0] + (c.x - lx);
    c.z = spot[1] + (c.z - lz);
    if (!walker.canStand(c.x, c.z)) [c.x, c.z] = spot;
  }
  const data = structuredClone(combatData);
  for (const k of data.enemies) if (k.hunt) k.hunt.every = [5, 10];
  console.info(`?hunt=1: стадо оленей у (${spot[0].toFixed(0)}, ${spot[1].toFixed(0)}), в ${Math.hypot(spot[0] - den[0], spot[1] - den[1]).toFixed(0)} м от логова.`);
  return data;
}
