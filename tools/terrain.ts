// Генерация рельефа области в файлы для песочницы и движка:
//   npm run terrain
// Вход: data/area.json (что где) + data/terrain.json (как строить).
// Выход в build/terrain/ (не в git — пересобирается командой):
//   heightmap.png   — высоты, 16-bit оттенки серого, 0 = 0 м, 65535 = maxHeight
//   heightmap.r16   — то же сырыми байтами (little-endian) для Unity: Import Raw, Depth 16, Byte Order Windows
//   water.png       — уровень воды в той же шкале, 0 = воды нет (water.r16 — то же сырыми байтами)
//   waterflow.rgba8 — вид воды: течение, бурление и муть, метры до берега (src/world/water-look.ts), 4 байта на узел
//   surfaces.png    — номер поверхности (8-bit), расшифровка в terrain.json (surfaces.r8 — сырыми байтами)
//   terrain.json    — размеры, шкала высот, список поверхностей с метками и цветами, правила ходьбы
//   props.json      — объекты (деревья, камни, дома, объекты на точках) в координатах движка + их виды
//   points.json     — точки (NPC, враги, головоломки) и квесты в координатах движка
//   settlements.json — поселения и участки (готовые дома и места под будущие постройки) в координатах движка
//   surfaces_look.r8 — поверхность для цвета земли: под дорогами — соседняя трава (дорогу рисует лента)
//   paths.json      — ленты дорог, место точек на них и живая трава у дорог
//   ground.json, ground_*.rgba — рисунок земли вблизи (data/ground.json): текстуры сырыми RGBA, числа для шейдеров
//   look.json       — вид мира в движке (data/look.json, проверенный): cel-shading, трава, вода, горы, небо
// Сырые .r16/.r8 читает импорт в Unity (engine/unity): 16-bit PNG Unity грузит ненадёжно.
// И картинка для глаз: docs/world/terrain-preview.png (тени, горизонтали через 5 м, цвета поверхностей).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { validateArea } from '../src/world/area.ts';
import { generateTerrain, heightAt, slopeAt, waterAt } from '../src/world/terrain.ts';
import { kindModelVariants, placeProps, propVariant, validateProps } from '../src/world/props.ts';
import { naturalPaths, grassyGround, pathGround, pathRibbon, pathTufts, validatePaths } from '../src/world/paths.ts';
import { layerIndex, mipTexture, NO_LAYER, NOISE_TILE, roadGrass, sampleTexture, validateGround } from '../src/world/ground-shade.ts';
import { GROUND_LAYERS, NOISE_SIZE, noiseTexture } from '../src/world/ground-textures.ts';
import { drawGroundLayers } from './render/ground-layers.ts';
import { validateDayCycle } from '../src/world/daycycle.ts';
import { validateLook } from '../src/world/look.ts';
import { fallPoints, waterLookMap } from '../src/world/water-look.ts';
import { loadArea, loadCreatures, loadDayCycle, loadGround, loadKnownTags, loadLook, loadPaths, loadProps, loadSettlements, loadTerrainParams } from '../src/world/load.ts';
import { settlementLots } from '../src/world/settlement.ts';
import { placeCreatures, validateCreatures } from '../src/world/creatures.ts';
import { encodePng } from './png.ts';
import { renderPreview } from './preview.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT_DIR = join(ROOT, 'build', 'terrain');
// 3D-модели видов объектов (поле model в data/props.json). Арт — через Git LFS.
const MODELS_DIR = join(ROOT, 'art', 'models');
const PREVIEW = join(ROOT, 'docs', 'world', 'terrain-preview.png');

const area = loadArea();
const params = loadTerrainParams();
const propsParams = loadProps();
const problems = validateArea(area, loadKnownTags());
if (problems.length) {
  console.error('В data/area.json есть ошибки:\n- ' + problems.join('\n- '));
  process.exit(1);
}
const propProblems = validateProps(propsParams, area, loadKnownTags());
if (propProblems.length) {
  console.error('В data/props.json есть ошибки:\n- ' + propProblems.join('\n- '));
  process.exit(1);
}

const look = loadLook();
const dayProblems = validateDayCycle(loadDayCycle(), look, new Set(propsParams.kinds.map((k) => k.id)));
if (dayProblems.length) {
  console.error('В data/daycycle.json есть ошибки:\n- ' + dayProblems.join('\n- '));
  process.exit(1);
}
const lookProblems = validateLook(look, area.surfaces.map((s) => s.id));
if (lookProblems.length) {
  console.error('В data/look.json есть ошибки:\n- ' + lookProblems.join('\n- '));
  process.exit(1);
}

const started = performance.now();
const t = generateTerrain(area, params);
const ms = Math.round(performance.now() - started);
const { res, heights, water, surface } = t;
const n = res * res;

// ---------- файлы для движка ----------
const to16 = (h: number) => Math.round(Math.min(1, Math.max(0, h / params.maxHeight)) * 65535);
const h16 = new Uint16Array(n);
const w16 = new Uint16Array(n);
for (let i = 0; i < n; i++) {
  h16[i] = to16(heights[i]);
  w16[i] = Number.isNaN(water[i]) ? 0 : Math.max(1, to16(water[i]));
}
/** 16-bit значения сырыми байтами, little-endian (Unity: Byte Order Windows). */
const raw16 = (v: Uint16Array) => {
  const buf = Buffer.alloc(v.length * 2);
  for (let i = 0; i < v.length; i++) buf.writeUInt16LE(v[i], i * 2);
  return buf;
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'heightmap.png'), encodePng(res, res, 'gray16', h16));
writeFileSync(join(OUT_DIR, 'heightmap.r16'), raw16(h16));
writeFileSync(join(OUT_DIR, 'waterflow.rgba8'), waterLookMap(area, t, fallPoints(area, propsParams.kinds)));
writeFileSync(join(OUT_DIR, 'water.png'), encodePng(res, res, 'gray16', w16));
writeFileSync(join(OUT_DIR, 'water.r16'), raw16(w16));
writeFileSync(join(OUT_DIR, 'surfaces.png'), encodePng(res, res, 'gray8', surface));
writeFileSync(join(OUT_DIR, 'surfaces.r8'), Buffer.from(surface.buffer, surface.byteOffset, surface.byteLength));

// Качество из песочницы: шаг воды и дальность объектов движок берёт отсюда, а не из своих чисел.
const render = JSON.parse(readFileSync(join(ROOT, 'data', 'render.json'), 'utf8'));

let minH = Infinity;
let maxH = -Infinity;
for (const h of heights) {
  minH = Math.min(minH, h);
  maxH = Math.max(maxH, h);
}
const meta = {
  _note: 'Сгенерировано npm run terrain из data/area.json и data/terrain.json. Не править руками.',
  area: area.id,
  size: area.size,
  resolution: res,
  cellSize: t.cell,
  heightScale: params.maxHeight,
  heightRange: [round(minH), round(maxH)],
  waterLevel: area.waterLevel,
  coordinates: 'Пиксель (0,0) — северо-западный угол. x — на восток, z — на юг. В движке: worldX = x - size/2, worldZ = z - size/2.',
  files: {
    heightmap: 'heightmap.png (16-bit) / heightmap.r16 (little-endian): метры = значение / 65535 * heightScale',
    water: 'water.png (16-bit) / water.r16: уровень воды в той же шкале, 0 — воды нет',
    surfaces: 'surfaces.png (8-bit) / surfaces.r8: номер в списке surfaces',
  },
  // Правила ходьбы — те же, что в песочнице и в npm run walk (src/world/walk.ts): движок берёт их отсюда.
  walk: {
    slope: params.walkableSlope,
    wadeDepth: params.wadeDepth,
    speed: params.walkSpeed,
    heroRadius: propsParams.heroRadius,
    // Прыжок и лазание (решено 10 дек 2026): уступ до jumpHeight, падение с gravity; лезть — у метки climbTag.
    jumpHeight: params.jump.height,
    gravity: params.jump.gravity,
    climbTag: params.climb.tag,
    climbReach: params.climb.reach,
    climbSpeed: params.climb.speed,
  },
  // Шаг сетки глади воды в клетках — ближний уровень воды в песочнице (data/render.json → water.lod).
  waterStep: render.water.lod[0].step,
  surfaces: area.surfaces.map((s, index) => ({ index, ...s })),
};
writeFileSync(join(OUT_DIR, 'terrain.json'), JSON.stringify(meta, null, 2) + '\n');

// Объекты: те же, что в песочнице. Координаты — сразу движковые (центр карты в 0), поворот в градусах.
const props = placeProps(area, t, propsParams);
const kindsById = new Map(propsParams.kinds.map((k) => [k.id, k]));
const half = area.size / 2;
// Дальность прорисовки и тени — те же, что в песочнице (data/render.json): движок переводит их в LOD.
const propsOut = {
  _note: 'Сгенерировано npm run terrain из data/area.json, data/props.json и data/render.json. Не править руками.',
  coordinates:
    'x — на восток, z — на юг, центр карты в (0, 0); y — высота основания в метрах. rotY — градусы против часовой стрелки, если смотреть сверху (0 — лицом на юг, +z). Фигуры вида: size — [x, высота, z] при scale 1, y — низ фигуры над основанием.',
  draw: {
    far: render.props.far,
    smallHeight: render.props.smallHeight,
    smallFar: render.props.smallFar,
    // Только Unity: высокие деревья с дальним уровнем модели видны до bigFar (дымка там дальше). Нет поля — 0, как раньше.
    bigHeight: render.props.bigHeight ?? 0,
    bigFar: render.props.bigFar ?? 0,
    casterHeight: render.shadow.casterHeight,
  },
  // Папка моделей (поле model у видов) — относительно этой папки выгрузки, чтобы движок нашёл её на любой машине.
  modelsDir: relative(OUT_DIR, MODELS_DIR).split(sep).join('/'),
  // Папка data/ — игра в Unity читает те же таблицы ядром C# (импорт копирует их в StreamingAssets).
  dataDir: relative(OUT_DIR, join(ROOT, 'data')).split(sep).join('/'),
  // becomesKinds — во что вид превращается от магии, списком: JsonUtility в Unity словарь becomes не читает.
  kinds: propsParams.kinds.map((k) => {
    const next = [...new Set(Object.values(k.becomes ?? {}))].filter(Boolean);
    return next.length ? { ...k, becomesKinds: next } : k;
  }),
  instances: props.map((p) => ({
    kind: p.kind,
    x: round(p.x - half),
    y: round(p.y),
    z: round(p.z - half),
    rotY: Math.round((p.rot * 180) / Math.PI),
    scale: Math.round(p.scale * 100) / 100,
    ...(p.point ? { point: p.point } : {}),
    // Вариант модели природы (modelSet): тот же, что в песочнице, — по месту объекта.
    ...(kindsById.get(p.kind)?.modelSet ? { variant: propVariant(p, kindsById.get(p.kind)!.modelVariants ?? 1) } : {}),
  })),
};
writeFileSync(join(OUT_DIR, 'props.json'), JSON.stringify(propsOut) + '\n');

// Существа (data/creatures.json): мирные стада и рои мотыльков. Враги (волки, болотники) — в лагерях combat.json.
// Координаты движковые, как у props.json; rotY — градусы, 0 — лицом на юг (+z), как у моделей art/models/creatures.
const creaturesData = loadCreatures();
const creatureProblems = validateCreatures(creaturesData, area, propsParams);
if (creatureProblems.length) {
  console.error('В data/creatures.json есть ошибки:\n- ' + creatureProblems.join('\n- '));
  process.exit(1);
}
const places = placeCreatures(area, t, props, propsParams, creaturesData);
const creaturesOut = {
  _note: 'Сгенерировано npm run terrain из data/creatures.json. Не править руками.',
  modelsDir: relative(OUT_DIR, join(MODELS_DIR, 'creatures')).split(sep).join('/'),
  species: Object.entries(creaturesData.species).map(([id, sp]) => ({ id, name: sp.name, file: sp.file, enemy: sp.enemy ?? '', height: sp.height, lodDistances: sp.lods.map((l) => l.distance) })),
  moth: creaturesData.moth.file,
  creatures: places.creatures.map((c) => ({ species: c.species, x: round(c.x - half), y: round(c.y), z: round(c.z - half), rotY: Math.round((c.rot * 180) / Math.PI), scale: Math.round(c.scale * 100) / 100, herd: c.herd })),
  swarms: places.swarms.map((w) => ({ at: w.at, x: round(w.x - half), y: round(w.y), z: round(w.z - half), count: w.count, radius: w.radius, heightMin: w.height[0], heightMax: w.height[1] })),
};
writeFileSync(join(OUT_DIR, 'creatures.json'), JSON.stringify(creaturesOut) + '\n');

// Натуральные тропинки (data/paths.json): готовые ленты — точки и цвет с прозрачностью, как в песочнице.
// Движок строит из них меш поверх земли (PathBuilder.cs). Координаты движковые; z — на юг.
const pathParams = loadPaths();
const pathProblems = validatePaths(pathParams, area);
if (pathProblems.length) {
  console.error('В data/paths.json есть ошибки:\n- ' + pathProblems.join('\n- '));
  process.exit(1);
}
const isWet = (x: number, z: number) => waterAt(t, x, z) !== null;
// Земля под лентами красится соседней травой; turf — вокруг трава или голая земля города.
const lookSurface = pathGround(area, t, pathParams).surface;
const turfAt = grassyGround(area, t, lookSurface);
const trails = naturalPaths(area, pathParams, propsParams.seed).map((trail, k) => {
  const r = pathRibbon(trail, k, pathParams, propsParams.seed, (x, z) => heightAt(t, x, z), isWet, turfAt);
  const pos = Array.from(r.pos, (v, i) => (i % 3 === 1 ? round(v) : round(v - half)));
  return { road: trail.road, across: r.across, rows: r.rows, pos, rgba: Array.from(r.rgba, (v) => Math.round(v * 255)), at: Array.from(r.road, round2), turf: Array.from(r.turf, round2) };
});
// Рисунок земли вблизи (data/ground.json): текстуры, числа для шейдеров, живая трава на клочьях у дорог.
const ground = loadGround();
const groundProblems = validateGround(ground, area);
if (groundProblems.length) {
  console.error('В data/ground.json есть ошибки:\n- ' + groundProblems.join('\n- '));
  process.exit(1);
}
const noise = noiseTexture(ground.textures.seed);
writeFileSync(join(OUT_DIR, 'ground_noise.rgba'), noise.data);
(await drawGroundLayers(ground, ground.textures.size)).forEach((tex, k) => writeFileSync(join(OUT_DIR, `ground_${GROUND_LAYERS[k]}.rgba`), tex.data));
// Unity читает JSON без словарей: слои — списком по номерам, поверхности — номером слоя.
const groundOut = {
  ...ground,
  textures: { ...ground.textures, noiseSize: NOISE_SIZE },
  layerList: GROUND_LAYERS.map((id) => ({ id, ...ground.layers[id] })),
  surfaceLayers: area.surfaces.map((s) => ({ surface: s.id, layer: layerIndex(ground, s.id) })).filter((s) => s.layer !== NO_LAYER),
  colors: pathParams.colors,
  rutWidth: pathParams.ruts.width,
};
writeFileSync(join(OUT_DIR, 'ground.json'), JSON.stringify(groundOut, null, 2) + '\n');
const noiseAt = mipTexture(noise);
const spot = (x: number, z: number, tile: number) => sampleTexture(noiseAt, x, z, tile);
const roadMask = (x: number, z: number, e: number, q: number) =>
  roadGrass(ground.road, e, q, spot(x, z, NOISE_TILE.clump)[0], spot(x, z, NOISE_TILE.fray)[1], spot(x, z, NOISE_TILE.broad)[2], 0.5);
const tufts = pathTufts(naturalPaths(area, pathParams, propsParams.seed), pathParams, ground.tufts, propsParams.seed, roadMask, undefined, turfAt)
  .flatMap((g) => [round2(g.x - half), round2(g.z - half), Math.round((g.rot * 180) / Math.PI), round2(g.scale)]);
writeFileSync(join(OUT_DIR, 'surfaces_look.r8'), lookSurface);
const pathsOut = {
  _note: 'Сгенерировано npm run terrain из data/paths.json и data/area.json. Не править руками.',
  coordinates: 'pos — x, y, z точек ленты подряд (x — на восток, z — на юг от центра карты, y — высота над землёй уже с lift); строки поперёк тропы по across точек; rgba — цвет и непрозрачность 0..255. Треугольники: точки a = строка·across + столбец, b = a + 1, d = a + across, e = d + 1 → (a, b, d), (b, e, d) — лицом вверх. at — место точки на дороге, по 4 числа: м от края (минус — внутри), м от середины колеи (9 — колей нет), вбок от середины по x и z; turf — вокруг точки трава (1) или голая земля города (0).',
  lift: pathParams.lift,
  trails,
  // Живая трава у дорог и между колеями: x, z, поворот в градусах, размер — подряд.
  tufts,
};
writeFileSync(join(OUT_DIR, 'paths.json'), JSON.stringify(pathsOut) + '\n');
// Unity читает JSON через JsonUtility — он не понимает словарей, поэтому «id → значение» становится списком.
const lookOut = {
  ...look,
  ground: { ...look.ground, surfaces: Object.entries(look.ground.surfaces).map(([id, v]) => ({ id, ...v })) },
  grass: { ...look.grass, density: Object.entries(look.grass.density).map(([id, value]) => ({ id, value })) },
};
writeFileSync(join(OUT_DIR, 'look.json'), JSON.stringify(lookOut, null, 2) + '\n');
// Модели, которых ещё нет в art/models, — не ошибка: движок поставит фигуры. Но сказать об этом надо.
const missingModels = propsParams.kinds.filter((k) => k.model && !existsSync(join(MODELS_DIR, k.model)));
for (const k of missingModels) console.warn(`  нет модели art/models/${k.model} (вид ${k.id}) — в движке останутся фигуры`);
// Уровни подробности в Unity — webLods с расширением model (дом.obj рядом с дом.glb).
for (const k of propsParams.kinds) {
  if (!k.model || !k.webLods) continue;
  const ext = extname(k.model);
  for (const l of k.webLods) {
    const file = l.model.slice(0, -extname(l.model).length) + ext;
    if (!existsSync(join(MODELS_DIR, file))) console.warn(`  нет уровня art/models/${file} (вид ${k.id}) — в Unity вдали останется предыдущий`);
  }
}

// Наборы домов (modelSet + modelFar own): в Unity уровни — .obj рядом с .glb.
for (const k of propsParams.kinds) {
  if (k.modelFar !== 'own') continue;
  const lost = kindModelVariants(k).flat().filter((l) => !existsSync(join(MODELS_DIR, `${l.file}.obj`)));
  if (lost.length) console.warn(`  нет моделей набора art/models/${k.modelSet} (вид ${k.id}): ${lost.length} шт. — python art/models/buildings/source/town_run.py; в движке останутся фигуры`);
}

// Точки и квесты: в движке это пустые объекты-метки, к которым крепятся NPC, враги и головоломки.
// y — верх под точкой (вода, если она есть, иначе земля).
const pointsOut = {
  _note: 'Сгенерировано npm run terrain из data/area.json. Не править руками.',
  coordinates: propsOut.coordinates,
  points: area.points.map((p) => {
    const w = waterAt(t, p.pos[0], p.pos[1]);
    return {
      id: p.id,
      kind: p.kind,
      name: p.name,
      x: round(p.pos[0] - half),
      y: round(Math.max(heightAt(t, p.pos[0], p.pos[1]), w ?? -Infinity)),
      z: round(p.pos[1] - half),
      note: p.note ?? '',
      quest: p.quest ?? '',
      model: p.model ?? '',
      solutions: (p.solutions ?? []).map((s) => ({ text: s.text, chain: s.chain ?? '' })),
    };
  }),
  quests: area.quests.map((q) => ({ id: q.id, name: q.name, steps: q.steps, note: q.note ?? '' })),
};
writeFileSync(join(OUT_DIR, 'points.json'), JSON.stringify(pointsOut, null, 2) + '\n');

// Поселения: участки (готовые и свободные) — Unity ставит на свободные метку ReservedLot с размером и назначением.
// Координаты движковые, как у props.json: центр карты в (0, 0), y — земля под серединой участка.
const settlementsData = loadSettlements();
const settlementsOut = {
  _note: 'Сгенерировано npm run terrain из data/settlements.json. Не править руками. План — docs/world/city-plan.md.',
  coordinates: propsOut.coordinates,
  uses: settlementsData?.uses ?? [],
  settlements: (settlementsData?.settlements ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    x: round(s.at[0] - half),
    z: round(s.at[1] - half),
    rotY: s.rot ?? 0,
    note: s.note ?? '',
  })),
  lots: settlementsData
    ? settlementLots(settlementsData).map((l) => ({
        settlement: l.settlement,
        id: l.id,
        use: l.use,
        useName: l.useName,
        group: l.group,
        name: l.name,
        status: l.status,
        building: l.building ?? '',
        district: l.district ?? '',
        x: round(l.center[0] - half),
        y: round(heightAt(t, l.center[0], l.center[1])),
        z: round(l.center[1] - half),
        width: l.size[0],
        depth: l.size[1],
        rotY: l.rot,
        note: l.note ?? '',
      }))
    : [],
};
writeFileSync(join(OUT_DIR, 'settlements.json'), JSON.stringify(settlementsOut, null, 2) + '\n');

// ---------- превью для глаз ----------
writeFileSync(PREVIEW, encodePng(res, res, 'rgb8', renderPreview(area, t, props, propsParams)));

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

function round(v: number) {
  return Math.round(v * 10) / 10;
}


// ---------- сводка ----------
let walk = 0;
let wet = 0;
const cover = new Array(area.surfaces.length).fill(0);
for (let iz = 0; iz < res; iz++) {
  for (let ix = 0; ix < res; ix++) {
    const i = ix + iz * res;
    cover[surface[i]]++;
    if (!Number.isNaN(water[i])) wet++;
    else if (slopeAt(t, ix * t.cell, iz * t.cell) <= params.walkableSlope) walk++;
  }
}
const pct = (v: number) => `${Math.round((v / n) * 1000) / 10}%`;
console.log(`Рельеф ${area.name}: ${res}×${res} точек, шаг ${t.cell.toFixed(2)} м, ${ms} мс`);
console.log(`  высоты ${round(minH)}–${round(maxH)} м, вода ${pct(wet)}, можно пройти пешком ${pct(walk)}`);
console.log('  поверхности: ' + area.surfaces.map((s, k) => `${s.name} ${pct(cover[k])}`).join(', '));
const byKind = new Map<string, number>();
for (const p of props) byKind.set(p.kind, (byKind.get(p.kind) ?? 0) + 1);
console.log(`  объекты: ${props.length} из бюджета ${propsParams.budget} — ` + [...byKind].map(([k, n]) => `${k} ${n}`).join(', '));
console.log(`  файлы: ${OUT_DIR}`);
console.log(`  превью: ${PREVIEW}`);
