// Golden-файл мира: эталон TypeScript для сверки с C#-ядром (Runtime/Core/World/, тесты WorldGoldenTests.cs).
//   npm run golden:world  → build/golden/world.json
//
// Что внутри:
//   noise      — hash, valueNoise, fbm, ridged и Math.hypot в разных точках (в том числе отрицательных и далёких);
//   geometry   — pointInPolygon / insideDistance в точках вокруг каждой зоны области (с городом);
//   areaCheck  — validateArea: область с городом как есть и испорченные копии area.json → те же сообщения;
//   settlements — что добавляет город (зоны, тропы, placed, точки), участки в мире и проверка испорченных данных;
//   terrain    — сетка рельефа: размеры, сводка (высоты, вода, поверхности), выборка узлов, запросы heightAt/slopeAt/waterAt
//                и вся сетка целиком (base64: Float32 высоты и вода, Uint8 поверхности) — для полной сверки;
//   props      — объекты мира: сколько каких видов и откуда, первые и каждый сотый;
//   creatures  — стада и рои существ (placeCreatures) поверх тех же объектов.
// Детерминированно: ни времени, ни Math.random — те же данные дают тот же файл.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAreaRaw, loadKnownTags, loadSettlements, loadTerrainParams, loadProps } from '../src/world/load.ts';
import type { SettlementsData } from '../src/world/settlement.ts';
import { expandSettlements, settlementLots, validateSettlements } from '../src/world/settlement.ts';
import type { Area } from '../src/world/area.ts';
import { inZone, validateArea } from '../src/world/area.ts';
import { fbm, hash, ridged, valueNoise } from '../src/world/noise.ts';
import { generateTerrain, heightAt, insideDistance, slopeAt, waterAt, zoneBox } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { placeCreatures } from '../src/world/creatures.ts';
import { loadCreatures } from '../src/world/load.ts';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'build', 'golden');

/** Свой генератор (LCG), чтобы точки выборки не зависели от Math.random. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Убирает служебные поля "_…" (пояснения в данных): C# их не хранит. */
function clean<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clean) as T;
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')).map(([k, x]) => [k, clean(x)])) as T;
  }
  return v;
}

const raw = loadAreaRaw();
const settlements = loadSettlements()!;
const area = expandSettlements(raw, settlements);
const tp = loadTerrainParams();
const pp = loadProps();

// ---------- шум ----------
const rand = lcg(2026);
const hashes = Array.from({ length: 300 }, (_, k) => {
  const big = k % 3 === 0 ? 1e6 : 2000;
  const ix = Math.floor((rand() - 0.5) * big);
  const iz = Math.floor((rand() - 0.5) * big);
  const seed = k % 5 === 0 ? -Math.floor(rand() * 1e5) : Math.floor(rand() * 1e5);
  return { ix, iz, seed, v: hash(ix, iz, seed) };
});
const noise = Array.from({ length: 400 }, (_, k) => {
  const x = (rand() - 0.3) * (k % 4 === 0 ? 5000 : 60);
  const z = (rand() - 0.3) * (k % 4 === 0 ? 5000 : 60);
  const seed = Math.floor(rand() * 1000) - 100;
  const octaves = 1 + (k % 5);
  return { x, z, seed, octaves, value: valueNoise(x, z, seed), fbm: fbm(x, z, seed, octaves), ridged: ridged(x, z, seed, octaves) };
});
const hypot = Array.from({ length: 400 }, (_, k) => {
  const a = (rand() - 0.5) * (k % 3 === 0 ? 1e-3 : k % 3 === 1 ? 10 : 3000);
  const b = (rand() - 0.5) * (k % 2 === 0 ? 1 : 3000);
  return { a, b, v: Math.hypot(a, b) };
});

// ---------- геометрия: точки вокруг каждой зоны ----------
const geometry = area.zones.map((zone, k) => {
  const [x0, z0, x1, z1] = zoneBox(zone, 10);
  const r = lcg(100 + k);
  const pts = Array.from({ length: 24 }, () => {
    const x = x0 + (x1 - x0) * r();
    const z = z0 + (z1 - z0) * r();
    return [x, z, inZone([x, z], zone), insideDistance(zone, x, z)];
  });
  return { zone: zone.id, pts };
});

// ---------- поселения ----------
const kinds = pp.kinds.map((k) => k.id);
const surfaces = raw.surfaces.map((s) => s.id);
/** Испорченные копии settlements.json: что скажет проверка. */
function brokenCases(): { name: string; data: SettlementsData }[] {
  const copy = (): SettlementsData => JSON.parse(JSON.stringify(settlements));
  const out: { name: string; data: SettlementsData }[] = [{ name: 'данные как есть', data: copy() }];
  const add = (name: string, f: (d: SettlementsData) => void) => {
    const d = copy();
    f(d);
    out.push({ name, data: d });
  };
  const s0 = (d: SettlementsData) => d.settlements[0];
  add('повтор назначения', (d) => d.uses.push({ ...d.uses[0] }));
  add('назначение без размера', (d) => delete (d.uses[1] as any).size);
  add('нет колышка', (d) => (d.marker.stake = 'nope'));
  add('пустая табличка', (d) => (d.marker.sign = ''));
  add('нет поверхности участка', (d) => (d.lotSurface = 'lava'));
  add('повтор поселения', (d) => d.settlements.push({ ...s0(d) }));
  add('at не пара', (d) => ((s0(d) as any).at = [1, 2, 3]));
  add('стена без вида и шага', (d) => {
    const w = s0(d).walls![0];
    w.kind = 'nope';
    w.tower = undefined as any;
    w.spacing = 0;
    w.runs.push([[0, 0]]);
    w.gates[0].width = -1;
  });
  add('участки: повтор, назначение, размер, статус, дом, квартал', (d) => {
    const lots = s0(d).lots!;
    lots.push({ ...lots[0] });
    lots[1].use = 'nope';
    lots[2].size = [0, 10];
    (lots[3] as any).status = 'ruined';
    const built = lots.find((l) => l.status === 'built');
    if (built) built.building = 'nope';
    lots[4].district = 'nowhere';
  });
  add('участки налезают', (d) => {
    const lots = s0(d).lots!;
    lots[5].center = [...lots[6].center];
    lots[7].rot = 45;
    lots[7].center = [lots[8].center[0] + 3, lots[8].center[1]];
  });
  return out;
}
const validation = brokenCases().map(({ name, data }) => ({ name, data, problems: validateSettlements(data, kinds, surfaces) }));

const settlementGolden = {
  raw: { zones: raw.zones.length, roads: raw.roads.length, placed: (raw.placed ?? []).length, points: raw.points.length },
  expanded: { zones: area.zones.length, roads: area.roads.length, placed: area.placed!.length, points: area.points.length },
  added: clean({
    zones: area.zones.slice(raw.zones.length),
    roads: area.roads.slice(raw.roads.length),
    placed: area.placed!.slice((raw.placed ?? []).length),
    points: area.points.slice(raw.points.length),
  }),
  lots: clean(settlementLots(settlements)),
  kinds,
  surfaces,
  validation,
};

// ---------- проверка области ----------
const tags = loadKnownTags();
/** Испорченные копии area.json (без города): что скажет validateArea. data: null — область с городом как есть. */
function areaCases(): { name: string; data: Area | null }[] {
  const out: { name: string; data: Area | null }[] = [{ name: 'область с городом как есть', data: null }];
  const add = (name: string, f: (a: Area) => void) => {
    const a: Area = structuredClone(raw);
    f(a);
    out.push({ name, data: a });
  };
  add('размер и поверхности', (a) => {
    a.size = 0;
    a.surfaces[0].tags.push('sticky');
    a.surfaces.push({ ...a.surfaces[1] });
    a.base.surface = 'lava';
    (a.border as any).surface = undefined;
  });
  add('зоны', (a) => {
    const z = a.zones;
    (z[0] as any).relief = 'mountain';
    delete z[1].height;
    z[2].height = [10, 5];
    z[3].circle = { center: [100, 100], radius: 5 };
    delete z[4].polygon;
    z[5].blend = 0;
    z.push({ id: 'tiny', name: 'Плохая', surface: 'lava', relief: 'flat', height: [1, 1], polygon: [[-5, 3], [3000, 4]] });
    z.push({ id: 'dot', name: 'Точка', surface: 'meadow', relief: 'keep', circle: { center: [5000, 1], radius: 0 }, labelAt: [-1, -1] });
    z.push({ ...z[6] });
  });
  add('реки, обрывы, тропы', (a) => {
    a.rivers[0].points = [a.rivers[0].points[0]];
    a.rivers[1].width = 0;
    a.rivers[2].shallows = [[-3, 10]];
    a.cliffs[0].points = [[10, 10]];
    a.roads.push({ ...a.roads[0] });
    a.roads[1].width = 0;
    a.roads[2].surface = 'lava';
    a.roads[3].points.push([2100, 50]);
  });
  add('точки и квесты', (a) => {
    const p = a.points;
    p.push({ ...p[1] });
    (p[2] as any).kind = 'boss';
    p[3].pos = [-10, 5];
    p[4].pos = [5, 1000];
    p[5].quest = 'nope';
    (p[6] as any).on = 'air';
    const puzzle = p.find((q) => q.kind === 'puzzle')!;
    puzzle.solutions = puzzle.solutions!.slice(0, 1);
    p[7].passage = { from: [1, 1], to: [2, 2] };
    const withPassage = p.filter((q) => q.kind === 'puzzle');
    (withPassage[1] as any).passage = { from: 'там', to: [3, 3] };
    withPassage[2].passage = { from: [-1, 0], to: [10, 5000] };
    p.push({ id: 'start2', kind: 'start', name: 'Второй старт', pos: [500, 500] });
    a.arena = 'nowhere';
    a.quests.push({ ...a.quests[0] });
    a.quests[0].steps.push('nowhere');
  });
  return out;
}
const areaCheck = {
  tags,
  cases: areaCases().map(({ name, data }) => ({ name, data, problems: validateArea(data ?? area, tags) })),
};

// ---------- рельеф ----------
let t0 = performance.now();
const t = generateTerrain(area, tp);
const terrainMs = performance.now() - t0;
const n = t.res * t.res;
let minH = Infinity;
let maxH = -Infinity;
let sumH = 0;
let waterCells = 0;
const histogram = new Array(area.surfaces.length).fill(0);
for (let i = 0; i < n; i++) {
  const h = t.heights[i];
  if (h < minH) minH = h;
  if (h > maxH) maxH = h;
  sumH += h;
  if (!Number.isNaN(t.water[i])) waterCells++;
  histogram[t.surface[i]]++;
}
const ri = lcg(7);
const indices = Array.from({ length: 4000 }, () => Math.floor(ri() * n));
const nanToNull = (v: number) => (Number.isNaN(v) ? null : v);
const queries = Array.from({ length: 1500 }, () => {
  const x = ri() * (t.size + 20) - 10;
  const z = ri() * (t.size + 20) - 10;
  return { x, z, height: heightAt(t, x, z), slope: slopeAt(t, x, z), water: waterAt(t, x, z) };
});
const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const terrainGolden = {
  size: t.size,
  res: t.res,
  cell: t.cell,
  stats: { minHeight: minH, maxHeight: maxH, meanHeight: sumH / n, waterCells, surfaceHistogram: histogram },
  samples: {
    indices,
    heights: indices.map((i) => t.heights[i]),
    water: indices.map((i) => nanToNull(t.water[i])),
    surface: indices.map((i) => t.surface[i]),
  },
  queries,
  grid: { heights: b64(t.heights), water: b64(t.water), surface: b64(t.surface) },
};

// ---------- объекты ----------
t0 = performance.now();
const props = placeProps(area, t, pp);
const propsMs = performance.now() - t0;
const byKind: Record<string, number> = {};
const byFrom: Record<string, number> = {};
for (const pr of props) {
  byKind[pr.kind] = (byKind[pr.kind] ?? 0) + 1;
  byFrom[pr.from] = (byFrom[pr.from] ?? 0) + 1;
}
const fixedCount = props.filter((pr) => pr.from !== 'scatter').length;
const propsGolden = {
  total: props.length,
  byKind,
  byFrom,
  fixed: props.slice(0, fixedCount),
  firstScatter: props.slice(fixedCount, fixedCount + 300),
  everyHundredth: props.flatMap((pr, k) => (k % 100 === 0 ? [{ index: k, ...pr }] : [])),
};

// ---------- существа ----------
t0 = performance.now();
const places = placeCreatures(area, t, props, pp, loadCreatures());
const creaturesMs = performance.now() - t0;
const creaturesGolden = { creatures: places.creatures, swarms: places.swarms };

mkdirSync(OUT, { recursive: true });
const golden = {
  generatedBy: 'tools/golden-world.ts',
  timing: { terrainMs: Math.round(terrainMs), propsMs: Math.round(propsMs), creaturesMs: Math.round(creaturesMs) },
  noise: { hashes, noise, hypot },
  geometry,
  areaCheck,
  settlements: settlementGolden,
  terrain: terrainGolden,
  props: propsGolden,
  creatures: creaturesGolden,
};
writeFileSync(join(OUT, 'world.json'), JSON.stringify(golden) + '\n');
console.log(
  `build/golden/world.json: зон ${area.zones.length}, участков ${settlementGolden.lots.length}, сетка ${t.res}×${t.res} ` +
    `(рельеф ${Math.round(terrainMs)} мс), объектов ${props.length} (${Math.round(propsMs)} мс), существ ${places.creatures.length}, роёв ${places.swarms.length}`,
);
