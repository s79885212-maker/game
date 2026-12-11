// Проверка области пешком:
//   npm run walk
// Тот же рельеф и объекты, что в песочнице, то же правило шага (src/world/walk.ts). Считает:
//   • куда герой доходит от старта и где застревает (дошёл, а назад к старту не выйти);
//   • путь и время по каждому квесту, от шага к шагу;
//   • можно ли обойти пешком головоломки, стоящие на тропах;
//   • работают ли решения головоломок с проходом (passage): цепочка кастуется по-настоящему, мир
//     меняется по data/effects.json (src/world/puzzles.ts). Квесты считаются в мире, где они решены.
// Выход: reports/area-walk.md (не в git, пересобирается) и карта docs/world/walk-map.png.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Vec2 } from '../src/world/area.ts';
import { validateArea } from '../src/world/area.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps, validateProps } from '../src/world/props.ts';
import { checkRoutes } from '../src/world/routes.ts';
import { cellOf } from '../src/world/walk.ts';
import type { FrozenOverlay } from '../src/world/effects.ts';
import { impactFromCast, mergeOverlays, validateEffects } from '../src/world/effects.ts';
import { checkPuzzles, withMagic } from '../src/world/puzzles.ts';
import { loadArea, loadEffects, loadKnownTags, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { cast, enchantFromCast, findReactions, loadRuneBook, parseChain, strike } from '../src/magic/index.ts';
import { castSpell, impactFromSpell, loadBlockBook, loadMagicWorldRules } from '../src/spell/index.ts';
import { encodePng } from './png.ts';
import { hexToRgb, renderPreview } from './preview.ts';

const ROOT = join(import.meta.dirname, '..');
const REPORT = join(ROOT, 'reports', 'area-walk.md');
const MAP = join(ROOT, 'docs', 'world', 'walk-map.png');

const area = loadArea();
const params = loadTerrainParams();
const propsParams = loadProps();
const effects = loadEffects();
const book = loadRuneBook();
const problems = [
  ...validateArea(area, loadKnownTags()),
  ...validateProps(propsParams, area, loadKnownTags()),
  ...validateEffects(effects, book.reactions.map((x) => x.id), loadKnownTags(), propsParams),
];
if (problems.length) {
  console.error('В данных есть ошибки:\n- ' + problems.join('\n- '));
  process.exit(1);
}

const started = performance.now();
const t = generateTerrain(area, params);
const props = placeProps(area, t, propsParams);
const puzzles = checkPuzzles(withMagic(area, 'old'), t, params, props, propsParams, effects, (a, b) => findReactions(a, b, book), {
  spell(chain) {
    const parsed = parseChain(chain, book);
    const res = cast(parsed, book);
    const harm = parsed.runes.some((x) => x.category === 'action' && x.kind === 'harm');
    return impactFromCast(res, harm) ?? `заклинание не сработало: ${res.issues[0]?.text ?? 'пустое'}`;
  },
  weapon(id, chain) {
    const w = book.weapons.find((x) => x.id === id);
    if (!w) return null;
    // Зачарованный клинок: цепочка с целью WEAPON ложится на оружие (как в песочнице).
    const enchant = chain ? enchantFromCast(cast(parseChain(chain, book), book), w, book) : null;
    const name = enchant ? `${w.name} + ${chain}` : w.name;
    return { name, swingTime: w.swingTime, reach: w.reach, arc: w.arc, hit: (tags: string[]) => strike(w, enchant, tags, book) };
  },
});
// Те же головоломки на новой магии (этап М6): решения spell из area.json, оружие без зачарования, пешком.
const spellBook = loadBlockBook();
const spellWorld = loadMagicWorldRules(spellBook);
const newPuzzles = checkPuzzles(withMagic(area, 'new'), t, params, props, propsParams, effects, (a, b) => findReactions(a, b, book), {
  spell(chain) {
    const c = castSpell(chain, spellBook);
    const reaction = (id: string) => book.reactions.find((x) => x.id === id);
    return impactFromSpell(c, spellBook, spellWorld, reaction) ?? `заклинание ничего не принесло в мир: ${c.run.oddities[0]?.text ?? 'пусто'}`;
  },
  weapon(id) {
    const w = book.weapons.find((x) => x.id === id);
    if (!w) return null;
    return { name: w.name, swingTime: w.swingTime, reach: w.reach, arc: w.arc, hit: (tags: string[]) => strike(w, null, tags, book) };
  },
});
// Квесты — в мире, где каждая головоломка решена первым сработавшим решением.
const worlds: FrozenOverlay[] = [];
const solvedIds = new Set<string>();
for (const pz of puzzles) {
  const first = pz.solutions.find((s) => s.opened && s.overlay);
  if (!first) continue;
  worlds.push(first.overlay!);
  solvedIds.add(pz.puzzle.id);
}
const r = checkRoutes(area, t, params, props, propsParams, { overlay: mergeOverlays(worlds), puzzles: solvedIds });
const ms = Math.round(performance.now() - started);

// ---------- текст ----------
const speed = params.walkSpeed;
const m = (v: number) => (v === Infinity ? '—' : `${Math.round(v)} м`);
const time = (v: number) => {
  if (v === Infinity) return 'не дойти';
  const s = Math.round(v / speed);
  return s < 60 ? `${s} с` : `${Math.floor(s / 60)} мин ${String(s % 60).padStart(2, '0')} с`;
};
const name = (id: string) => area.points.find((p) => p.id === id)?.name ?? id;
const at = ([x, z]: Vec2) => `[${Math.round(x)}, ${Math.round(z)}]`;
const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;

const unreachable = r.points.filter((p) => p.length === Infinity);
const trapArea = r.traps.reduce((s, p) => s + p.area, 0);
const lines: string[] = [];
lines.push(`# Проверка области пешком — ${area.name}`, '');
lines.push(
  `Сгенерировано \`npm run walk\` (${new Date().toISOString().slice(0, 10)}). Правило шага как в песочнице: вверх не круче ` +
    `${params.walkableSlope}°, вброд не глубже ${params.wadeDepth} м, сквозь стволы и стены нельзя, вниз — всегда. ` +
    `Прыжком — уступ до ${params.jump.height} м с ровным верхом; у метки «${params.climb.tag}» (лоза, груда камней, ` +
    `открытая дверь) — вверх по любой крутизне. Скорость ${speed} м/с, сетка ${params.walkCheck.step} м. Точки на обрыве или в воде считаются достигнутыми ближе ${params.walkCheck.onRadius} м.`,
  '',
);
lines.push('![Карта проверки](../docs/world/walk-map.png)', '');
lines.push(
  'На карте: жёлтый — квест 1, голубой — квест 2, розовый — обход головоломок, красная заливка — где можно стоять, ' +
    'но от старта не дойти, оранжевая — ловушки (дошёл, а назад не выйти).',
  '',
);

lines.push('## Итог', '');
lines.push(`- Можно стоять: ${Math.round(r.standArea)} м²; дойти от старта: ${Math.round(r.reachArea)} м² (${pct(r.reachArea, r.standArea)}).`);
lines.push(
  r.traps.length
    ? `- Ловушки: ${r.traps.length} шт., всего ${Math.round(trapArea)} м² (допуск ${params.walkCheck.maxTrapArea} м²). Крупные: ` +
        r.traps.slice(0, 5).map((p) => `${at(p.center)} ${Math.round(p.area)} м²`).join(', ') + '.'
    : '- Ловушек нет: откуда бы герой ни спустился, он может вернуться к старту.',
);
lines.push(
  unreachable.length
    ? `- Не дойти от старта: ${unreachable.map((p) => `${p.point.name} (${p.point.id})`).join(', ')}.`
    : `- До всех ${r.points.length} точек можно дойти от старта.`,
);
for (const q of r.quests) lines.push(`- ${q.name}: ${m(q.length)}, ${time(q.length)} ходьбы.`);
lines.push('');

for (const q of r.quests) {
  lines.push(`## ${q.name} (${q.quest})`, '');
  lines.push('| Отрезок | Пешком | По прямой | Крюк | Время |', '|---|---|---|---|---|');
  for (const l of q.legs) {
    const detour = l.length === Infinity ? '—' : `×${(l.length / Math.max(1, l.straight)).toFixed(1)}`;
    lines.push(`| ${name(l.from)} → ${name(l.to)} | ${m(l.length)} | ${m(l.straight)} | ${detour} | ${time(l.length)} |`);
  }
  lines.push(`| **Всего** | **${m(q.length)}** | | | **${time(q.length)}** |`, '');
}

lines.push('## Головоломки на тропах: можно ли обойти пешком', '');
if (!r.bypasses.length) lines.push('Головоломок на тропах нет.', '');
else {
  lines.push('| Головоломка | Тропа | По тропе | В обход | Вывод |', '|---|---|---|---|---|');
  for (const b of r.bypasses) {
    const verdict =
      b.walkLength === Infinity
        ? 'не обойти — держит путь'
        : b.walkLength <= b.roadLength * 2
          ? '**обходится рядом — путь не держит**'
          : `обход в ${(b.walkLength / b.roadLength).toFixed(1)} раза длиннее`;
    lines.push(`| ${name(b.puzzle)} | ${b.road} | ${m(b.roadLength)} | ${m(b.walkLength)} | ${verdict} |`);
  }
  lines.push('');
}

lines.push('## Решения головоломок', '');
const conditional = area.points.filter((q) => q.kind === 'puzzle' && !solvedIds.has(q.id)).map((q) => q.id);
lines.push(
  'Проверены по-настоящему у головоломок с проходом (`passage` в area.json): цепочка кастуется в точку головоломки, ' +
    'мир меняется по `data/effects.json`, и ищется путь через проход. Решение работает, если путь не длиннее ' +
    `${params.walkCheck.puzzleDetour} × прямая. Квесты выше посчитаны в мире, где головоломка решена первым сработавшим ` +
    `решением; остальные головоломки (${conditional.join(', ') || 'нет'}) — условно: их объекты просто убраны.`,
  '',
);
const secs = (v: number) => (v === Infinity ? `дольше ${params.walkCheck.puzzleWatch} с` : `${Math.round(v)} с`);
for (const pz of puzzles) {
  lines.push(`### ${pz.puzzle.name} (${pz.puzzle.id})`, '');
  lines.push(`Без решения: ${m(pz.closedLength)} (по прямой ${m(pz.straight)}).`, '');
  lines.push('| Решение | Как | Работает | Открылось через | Держится | Путь |', '|---|---|---|---|---|---|');
  for (const s of pz.solutions) {
    const chain = s.solution.chain ? '`' + s.solution.chain + '`' : '';
    const how = s.solution.weapon
      ? `${s.solution.weapon}${chain ? ' + ' + chain : ''}, ударов: ${s.hits || '—'}`
      : chain || 'пешком';
    const ok = s.opened ? 'да' : s.how === 'walk' ? '—' : `**нет**: ${s.why}`;
    const when = s.opened ? `${s.openAt} с` : '—';
    lines.push(`| ${s.solution.text} | ${how} | ${ok} | ${when} | ${s.opened ? secs(s.openFor) : '—'} | ${m(s.length)} |`);
  }
  lines.push('');
}

lines.push('## Головоломки на новой магии (этап М6)', '');
lines.push('Решения `spell` из area.json кастуются новым ядром (`src/spell/`), след в мире — `data/magic/world.json`. Оружие — без зачарования (оружие на новой магии — после М9).', '');
lines.push('| Головоломка | Решение | Как | Работает | Держится |', '|---|---|---|---|---|');
for (const pz of newPuzzles) {
  for (const s of pz.solutions) {
    const how = s.solution.weapon ? `${s.solution.weapon}, ударов: ${s.hits || '—'}` : s.solution.chain ? '`' + s.solution.chain + '`' : 'пешком';
    const ok = s.opened ? 'да' : s.how === 'walk' ? '—' : `**нет**: ${s.why}`;
    lines.push(`| ${pz.puzzle.name} | ${s.solution.text} | ${how} | ${ok} | ${s.opened ? secs(s.openFor) : '—'} |`);
  }
}
lines.push('');

lines.push('## Все точки от старта', '');
lines.push('| Точка | Вид | Пешком | Время |', '|---|---|---|---|');
for (const p of [...r.points].sort((a, b) => a.length - b.length)) {
  lines.push(`| ${p.point.name}${p.point.on ? ` (${p.point.on === 'cliff' ? 'на обрыве' : 'в воде'})` : ''} | ${p.point.kind} | ${m(p.length)} | ${time(p.length)} |`);
}
lines.push('');

mkdirSync(join(ROOT, 'reports'), { recursive: true });
writeFileSync(REPORT, lines.join('\n'));

// ---------- карта ----------
const { res, cell } = t;
const img = renderPreview(area, t, props, propsParams);
const trapCells = new Uint8Array(r.grid.n * r.grid.n);
for (const p of r.traps) for (const c of p.cells) trapCells[c] = 1;
const mix = (i: number, [cr, cg, cb]: [number, number, number], k: number) => {
  img[i] = img[i] * (1 - k) + cr * k;
  img[i + 1] = img[i + 1] * (1 - k) + cg * k;
  img[i + 2] = img[i + 2] * (1 - k) + cb * k;
};
for (let iz = 0; iz < res; iz++) {
  for (let ix = 0; ix < res; ix++) {
    const x = ix * cell;
    const z = iz * cell;
    const c = cellOf(r.grid, [x, z]);
    const i = (ix + iz * res) * 3;
    if (trapCells[c]) mix(i, [255, 150, 0], 0.65);
    else if (r.forward.dist[c] === Infinity && r.grid.walker.canStand(x, z)) mix(i, [210, 60, 60], 0.45);
  }
}
const dot = (x: number, z: number, rgb: [number, number, number], size: number) => {
  const cx = Math.round(x / cell);
  const cz = Math.round(z / cell);
  for (let dz = -size; dz <= size; dz++) {
    for (let dx = -size; dx <= size; dx++) {
      const px = cx + dx;
      const pz = cz + dz;
      if (px < 0 || pz < 0 || px >= res || pz >= res || dx * dx + dz * dz > size * size + 1) continue;
      const i = (px + pz * res) * 3;
      img[i] = rgb[0];
      img[i + 1] = rgb[1];
      img[i + 2] = rgb[2];
    }
  }
};
const line = (path: Vec2[], rgb: [number, number, number]) => {
  for (let k = 1; k < path.length; k++) {
    const [ax, az] = path[k - 1];
    const [bx, bz] = path[k];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (cell * 0.5)));
    for (let s = 0; s <= steps; s++) dot(ax + ((bx - ax) * s) / steps, az + ((bz - az) * s) / steps, rgb, 1);
  }
};
const QUEST_COLORS: [number, number, number][] = [[255, 212, 0], [51, 214, 255], [180, 255, 120]];
for (const b of r.bypasses) line(b.path, [255, 79, 216]);
r.quests.forEach((q, k) => q.legs.forEach((l) => line(l.path, QUEST_COLORS[k % QUEST_COLORS.length])));
const KIND_COLORS: Record<string, string> = { start: '#2e9e4f', npc: '#4d7cff', enemy: '#c4483f', puzzle: '#f2b705', landmark: '#ffffff' };
for (const p of area.points) {
  dot(p.pos[0], p.pos[1], [0, 0, 0], 4);
  dot(p.pos[0], p.pos[1], hexToRgb(KIND_COLORS[p.kind] ?? '#ffffff'), 3);
}
writeFileSync(MAP, encodePng(res, res, 'rgb8', img));

// ---------- сводка ----------
console.log(`Проверка пешком ${area.name}: ${ms} мс`);
console.log(`  дойти от старта: ${Math.round(r.reachArea)} из ${Math.round(r.standArea)} м² (${pct(r.reachArea, r.standArea)}), ловушек ${r.traps.length} (${Math.round(trapArea)} м²)`);
console.log(`  не дойти: ${unreachable.length ? unreachable.map((p) => p.point.id).join(', ') : 'нет'}`);
for (const q of r.quests) console.log(`  ${q.name}: ${m(q.length)}, ${time(q.length)}`);
for (const b of r.bypasses) console.log(`  обход ${b.puzzle} по ${b.road}: ${m(b.walkLength)} вместо ${m(b.roadLength)}`);
for (const pz of puzzles) {
  const tried = pz.solutions.filter((s) => s.how !== 'walk');
  const failed = tried.filter((s) => !s.opened).map((s) => ` — нет: ${s.solution.text} (${s.why})`);
  console.log(`  ${pz.puzzle.id}: работает решений ${tried.length - failed.length} из ${tried.length}${failed.join('')}`);
}
for (const pz of newPuzzles) {
  const tried = pz.solutions.filter((s) => s.how !== 'walk');
  const failed = tried.filter((s) => !s.opened).map((s) => ` — нет: ${s.solution.text} (${s.why})`);
  console.log(`  ${pz.puzzle.id} (новая магия): работает ${tried.length - failed.length} из ${tried.length}, всего решений ${pz.solutions.length}${failed.join('')}`);
}
console.log(`  отчёт: ${REPORT}`);
console.log(`  карта: ${MAP}`);
