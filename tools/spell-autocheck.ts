// Автопроверка баланса новой магии (этап М3): перебирает раскладки и ищет перекосы и мёртвый контент.
//   npm run spell:autocheck  → reports/spell-autocheck.md
//
// Перебор: энергия × объект (ничего / вещество / вещество + форма / форма / то, что в мире) ×
// 1–2 явления × усилитель «Сила» на первом (нет, +1, −1) × направление. Мана — по умолчанию.
// Ценность раскладки = сила всех явлений × стабильность / цена: сколько надёжного эффекта на единицу маны.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { castSpell, loadBlockBook } from '../src/spell/index.ts';
import type { Block } from '../src/spell/index.ts';

const book = loadBlockBook();
const of = (stage: Block['stage']) => book.blocks.filter((b) => b.stage === stage);
const energies = of('energy').map((b) => b.id);
const materials = of('object').filter((b) => b.stage === 'object' && b.kind === 'material').map((b) => b.id);
const shapes = of('object').filter((b) => b.stage === 'object' && b.kind === 'shape').map((b) => b.id);
const worlds = of('object').filter((b) => b.stage === 'object' && b.kind === 'world').map((b) => b.id);
const phenomena = of('phenomenon').map((b) => b.id);
const directions = of('direction').map((b) => b.id);

// Пары веществ — только те, что смешиваются (вода + земля): иначе смеси не попали бы в перебор.
const matBlock = (id: string) => book.blocks.find((b) => b.stage === 'object' && b.kind === 'material' && b.material === id)?.id;
const pairs = book.world.mixes.flatMap((x) => {
  const a = matBlock(x.of[0]);
  const b = matBlock(x.of[1]);
  return a && b ? [[a, b]] : [];
});
const objects: string[][] = [
  [],
  ...materials.map((m) => [m]),
  ...pairs,
  ...materials.flatMap((m) => shapes.map((s) => [m, s])),
  ...shapes.map((s) => [s]),
  ...worlds.map((w) => [w]),
];
const phenSeqs: string[][] = [...phenomena.map((p) => [p]), ...phenomena.flatMap((a) => phenomena.map((b) => [a, b]))];
const amps = [[], ['POWER'], ['POWER:-1']];

interface Row {
  chain: string;
  energy: string;
  object: string;
  phen: string[];
  cost: number;
  power: number;
  stability: number;
  value: number;
  materials: string[];
  odd: string[];
}

const rows: Row[] = [];
for (const e of energies)
  for (const o of objects)
    for (const ps of phenSeqs)
      for (const a of amps)
        for (const d of directions) {
          const chain = [e, ...o, ps[0], ...a, ...ps.slice(1), d].join('-');
          const c = castSpell(chain, book);
          const power = c.phenomena.reduce((s, p) => s + p.power, 0);
          rows.push({
            chain,
            energy: e,
            object: o.join('+') || '—',
            phen: ps,
            cost: c.cost,
            power,
            stability: c.stability,
            value: c.cost ? (power * c.stability) / c.cost : 0,
            materials: c.run.things.map((t) => t.material ?? 'мир'),
            odd: c.run.oddities.map((o) => o.code),
          });
        }

const fmt = (x: number) => (Math.round(x * 100) / 100).toString().replace('.', ',');
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const group = (key: (r: Row) => string[]) => {
  const m = new Map<string, number[]>();
  for (const r of rows) for (const k of key(r)) (m.get(k) ?? m.set(k, []).get(k)!).push(r.value);
  return [...m].map(([k, v]) => ({ k, value: avg(v), n: v.length })).sort((a, b) => b.value - a.value);
};
const table = (title: string, g: { k: string; value: number; n: number }[]) => {
  const top = g[0]?.value ?? 1;
  const lines = g.map((x) => `| ${x.k} | ${fmt(x.value)} | ${Math.round((x.value / top) * 100)}% | ${x.n} |`);
  return [`### ${title}`, '', '| что | ценность | от лучшего | раскладок |', '|---|---|---|---|', ...lines, ''].join('\n');
};

const out: string[] = [];
out.push('# Автопроверка новой магии', '');
out.push(`Сгенерировано \`npm run spell:autocheck\`. Раскладок: **${rows.length}**. Мана — ${book.rules.mana.default}, мастерство 0, контроль 0,5.`);
out.push('Ценность = сила всех явлений × стабильность / цена. Перекос — когда один вариант заметно лучше остальных во всём.');
out.push('**Важно:** здесь сила явлений — без вещества. Что вещество делает с целью (урон от веса и прочности, ожог, путы) — `src/spell/world.ts` → `hitTarget` (этап М6), его проверяют `tests/spell-world.test.ts`.', '');

// 1. Перекосы по ступеням.
out.push('## Перекосы', '');
out.push(table('Энергия', group((r) => [r.energy])));
out.push(table('Объект', group((r) => [r.object.split('+')[0]])));
out.push(table('Явление (первое)', group((r) => [r.phen[0]])));
const warn: string[] = [];
for (const [title, g] of [
  ['энергия', group((r) => [r.energy])],
  ['явление', group((r) => [r.phen[0]])],
] as const) {
  if (g.length > 1 && g[g.length - 1].value < g[0].value * 0.5) {
    warn.push(`- **${title}**: «${g[g.length - 1].k}» вдвое хуже «${g[0].k}» (${fmt(g[g.length - 1].value)} против ${fmt(g[0].value)}).`);
  }
}
out.push('### Что бросается в глаза', '', ...(warn.length ? warn : ['- Явных перекосов (вдвое) нет.']), '');

// 2. Стабильность.
out.push('## Стабильность', '');
const buckets = [0, 0.25, 0.5, 0.75, 0.9, 1.01];
const lines: string[] = [];
for (let i = 0; i < buckets.length - 1; i++) {
  const n = rows.filter((r) => r.stability >= buckets[i] && r.stability < buckets[i + 1]).length;
  lines.push(`| ${Math.round(buckets[i] * 100)}–${Math.min(100, Math.round(buckets[i + 1] * 100))}% | ${n} | ${Math.round((n / rows.length) * 100)}% |`);
}
out.push('| стабильность | раскладок | доля |', '|---|---|---|', ...lines, '');

// 3. Мёртвый контент.
out.push('## Мёртвый контент', '');
const made = new Set(rows.flatMap((r) => r.materials));
const never = [...book.world.materials.keys()].filter((m) => !made.has(m));
out.push(`**Вещества, которые не получаются ни одной раскладкой (до 2 явлений):** ${never.length ? never.join(', ') : 'нет'}.`, '');
const noEffect = new Map<string, [number, number]>();
for (const r of rows) {
  for (const p of r.phen) {
    const v = noEffect.get(p) ?? [0, 0];
    v[1]++;
    if (r.odd.includes('no_effect')) v[0]++;
    noEffect.set(p, v);
  }
}
out.push('**Как часто явление «ничего не меняет»** (высокая доля — блок часто бесполезен):', '');
out.push('| явление | доля «ничего не меняет» |', '|---|---|');
for (const [p, [a, b]] of [...noEffect].sort((x, y) => y[1][0] / y[1][1] - x[1][0] / x[1][1])) out.push(`| ${p} | ${Math.round((a / b) * 100)}% |`);
out.push('');
const oddCount = new Map<string, number>();
for (const r of rows) for (const o of new Set(r.odd)) oddCount.set(o, (oddCount.get(o) ?? 0) + 1);
out.push('**Странности в переборе:** ' + ([...oddCount].map(([k, v]) => `${k} — ${v}`).join(', ') || 'нет'), '');

// 4. Лучшие и худшие.
const sorted = [...rows].sort((a, b) => b.value - a.value);
const list = (rs: Row[]) => rs.map((r) => `| \`${r.chain}\` | ${fmt(r.cost)} | ${fmt(r.power)} | ${Math.round(r.stability * 100)}% | ${fmt(r.value)} |`);
out.push('## Самые выгодные', '', '| цепочка | цена | сила | стаб. | ценность |', '|---|---|---|---|---|', ...list(sorted.slice(0, 10)), '');
out.push('## Самые невыгодные (без странностей)', '', '| цепочка | цена | сила | стаб. | ценность |', '|---|---|---|---|---|', ...list(sorted.filter((r) => !r.odd.length).slice(-10)), '');

const dir = join(import.meta.dirname, '..', 'reports');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'spell-autocheck.md'), out.join('\n'), 'utf8');
console.log(`Раскладок: ${rows.length}. Отчёт: reports/spell-autocheck.md`);
for (const w of warn) console.log(w.replace(/\*\*/g, ''));
if (never.length) console.log(`Не получаются: ${never.join(', ')}`);
