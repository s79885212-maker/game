// Откуда берутся цепочки для golden-файлов: тесты, отчёт автопроверки, данные мира, перебор и случайные.
// Всё детерминированно: тот же набор данных и тот же seed — тот же список.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng, tokenize } from '../../src/spell/index.ts';
import type { BlockBook } from '../../src/spell/index.ts';

export interface ChainSource {
  chain: string;
  /** Откуда взята — для сообщений теста C#, когда не совпало. */
  source: string;
}

const ROOT = join(import.meta.dirname, '..', '..');

/** Строки из тестов, похожие на цепочку: два блока и больше, хотя бы один известный. */
function fromTests(book: BlockBook): ChainSource[] {
  const out: ChainSource[] = [];
  const dir = join(ROOT, 'tests');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.test.ts')).sort()) {
    const text = readFileSync(join(dir, file), 'utf8');
    for (const m of text.matchAll(/'([A-Za-z_][A-Za-z_0-9:+\- ]*)'/g)) {
      const tokens = tokenize(m[1]);
      if (tokens.length >= 2 && tokens.some((t) => book.byId.has(t.id))) out.push({ chain: m[1], source: `tests/${file}` });
    }
  }
  return out;
}

/** Цепочки из таблиц отчёта `npm run spell:autocheck` (самые выгодные и невыгодные). Нет отчёта — пусто. */
function fromAutocheck(): ChainSource[] {
  const path = join(ROOT, 'reports', 'spell-autocheck.md');
  if (!existsSync(path)) return [];
  const text = readFileSync(path, 'utf8');
  return [...text.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => ({ chain: m[1], source: 'reports/spell-autocheck.md' }));
}

/** Все поля chain в файле данных (головоломки, враги, готовые заклинания, каталог вымысла). */
function fromData(file: string): ChainSource[] {
  const out: ChainSource[] = [];
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      for (const [k, v] of Object.entries(x)) {
        if (k === 'chain' && typeof v === 'string') out.push({ chain: v, source: `data/${file}` });
        else walk(v);
      }
    }
  };
  walk(JSON.parse(readFileSync(join(ROOT, 'data', file), 'utf8')));
  return out;
}

/** Перебор: каждое вещество и форма с каждой энергией, каждое явление на веществе и на самой энергии. */
function sweep(book: BlockBook): ChainSource[] {
  const ids = (stage: string, kind?: string) =>
    book.blocks.filter((b) => b.stage === stage && (!kind || (b.stage === 'object' && b.kind === kind))).map((b) => b.id);
  const energies = ids('energy');
  const objects = ids('object');
  const phenomena = ids('phenomenon');
  const directions = ids('direction');
  const out: ChainSource[] = [];
  const add = (chain: string) => out.push({ chain, source: 'перебор' });
  energies.forEach((e, i) => {
    for (const o of objects) add(`${e}-${o}-THROW-${directions[i % directions.length]}`);
  });
  phenomena.forEach((p, i) => {
    const e = energies[i % energies.length];
    add(`${e}-${p}-FORWARD`);
    add(`${e}-${objects[i % objects.length]}-${p}-POWER:2-${p}-SELF`);
    add(`${e}:25-${p}-POWER:-1-CHOSEN`);
  });
  for (const m of ids('modifier')) add(`GUST-STONE-${m}-THROW-FORWARD`);
  for (const c of ids('condition')) add(`FLAME-ORB-THROW-CHOSEN-${c}`);
  for (const a of ids('amplifier')) {
    add(`FLAME-ORB-${a}:3-THROW-FORWARD`);
    add(`FLAME-ORB-THROW-${a}:-3-FORWARD`);
  }
  return out;
}

/** Случайные цепочки: странный порядок, лишние числа, чужие слова, разные разделители. */
function random(book: BlockBook, count: number, seed: number): ChainSource[] {
  const rand = rng(seed);
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const ids = book.blocks.map((b) => b.id);
  const energies = book.blocks.filter((b) => b.stage === 'energy').map((b) => b.id);
  const seps = ['-', '-', '-', '-', ' ', ',', '>', '+'];
  const out: ChainSource[] = [];
  for (let i = 0; i < count; i++) {
    const len = 1 + Math.floor(rand() * 9);
    const parts: string[] = [];
    if (rand() < 0.8) parts.push(pick(energies) + (rand() < 0.4 ? `:${Math.floor(rand() * 130) - 5}` : ''));
    while (parts.length < len) {
      const r = rand();
      if (r < 0.04) parts.push('BANANA');
      else {
        const id = pick(ids);
        const stage = book.byId.get(id)!.stage;
        const withAmount = stage === 'amplifier' ? rand() < 0.6 : rand() < 0.05;
        parts.push(withAmount ? `${id}:${Math.floor(rand() * 9) - 4}` : id);
      }
    }
    let text = parts.join(pick(seps));
    if (rand() < 0.1) text = text.toLowerCase();
    out.push({ chain: text, source: `случайная #${i}` });
  }
  return out;
}

/** Нарочно странные записи: пусто, одна энергия, всё не по порядку. */
const ODD: string[] = [
  '',
  'GUST',
  'BANANA',
  'flame orb throw forward',
  'THROW-FLAME:500-BANANA-POWER:0-WATER:3',
  'FLAME:0-ORB:5-THROW-FORWARD',
  'POWER-SHARP-FLAME-THROW',
  'FLAME:+12-ORB-POWER:+2-THROW-FORWARD',
  'FLAME-FLAME-FLAME-THROW-THROW-FORWARD-SELF',
  'MOIST-WATER-EARTH-STONE-WOOD-ORB-WALL-COOL-THROW-FORWARD',
];

/** Все цепочки без повторов (первое появление решает источник). */
export function collectChains(book: BlockBook): ChainSource[] {
  const all = [
    ...ODD.map((chain) => ({ chain, source: 'странные' })),
    ...fromTests(book),
    ...fromAutocheck(),
    ...['area.json', 'combat.json', 'magic/learning.json', 'magic/fiction.json', 'magic/paper.json'].flatMap(fromData),
    ...sweep(book),
    ...random(book, 300, 2026),
  ];
  const seen = new Set<string>();
  return all.filter((c) => !seen.has(c.chain) && seen.add(c.chain));
}
