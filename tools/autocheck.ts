// Автопроверка баланса (блок 2.7 плана): перебирает все цепочки и пишет отчёт
// в reports/autocheck.md — слишком дешёвые и сильные, пустые, «зависания», мёртвый контент.
//   npm run autocheck                       — 1 действие, до 1 усилителя, любое условие (~1,8 млн комбинаций)
//   npm run autocheck -- --actions=2 --amps=0  — до 2 действий без усилителей
// Сила с условием считается по лучшему случаю (условие выполнено).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cast, formatChain, loadRuneBook, parseChain } from '../src/magic/index.ts';
import type { CastResult, Rune } from '../src/magic/index.ts';

const arg = (name: string, def: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? def);
const maxActions = arg('actions', 1);
const maxAmps = arg('amps', 1);
const SLOW_MS = 5;
const book = loadRuneBook();

/** Все последовательности из list длиной от min до max. */
function* seqs<T>(list: T[], min: number, max: number, prefix: T[] = []): Generator<T[]> {
  if (prefix.length >= min) yield prefix;
  if (prefix.length === max) return;
  for (const x of list) yield* seqs(list, min, max, [...prefix, x]);
}
const ampSeqs = [...seqs(book.amplifiers, 0, maxAmps)];
const actSeqs = [...seqs(book.actions, 1, maxActions)];

const results: CastResult[] = [];
const slow: { chain: string; ms: number }[] = [];
const backfireCount = new Map<string, number>();
const reactionCount = new Map<string, number>(book.reactions.map((r) => [r.id, 0]));
const runeUse = new Map<string, { clean: number; total: number }>(book.all.map((r) => [r.id, { clean: 0, total: 0 }]));
const crashes: { chain: string; error: string }[] = [];

const t0 = performance.now();
for (const e of book.energies)
  for (const o of [undefined, ...book.objects])
    for (const f of [undefined, ...book.forms])
      for (const amps of ampSeqs)
      for (const acts of actSeqs)
      for (const c of [undefined, ...book.conditions])
        for (const t of book.targets) {
          const runes = [e, o, f, ...amps, ...acts, c, t].filter(Boolean) as Rune[];
          const chain = formatChain(runes);
          const s = performance.now();
          let r: CastResult;
          try {
            r = cast(parseChain(chain, book), book);
          } catch (err) {
            crashes.push({ chain, error: (err as Error).message });
            continue;
          }
          const ms = performance.now() - s;
          if (ms > SLOW_MS) slow.push({ chain, ms });
          results.push(r);
          for (const b of r.backfires) backfireCount.set(b.id, (backfireCount.get(b.id) ?? 0) + 1);
          for (const x of r.reactions) reactionCount.set(x.id, (reactionCount.get(x.id) ?? 0) + 1);
          for (const rune of runes) {
            const u = runeUse.get(rune.id)!;
            u.total++;
            if (r.clean) u.clean++;
          }
        }
const elapsed = (performance.now() - t0) / 1000;

const clean = results.filter((r) => r.clean);
const eff = clean.map((r) => r.efficiency).sort((a, b) => a - b);
const pct = (p: number) => eff[Math.min(eff.length - 1, Math.floor((p / 100) * eff.length))] ?? 0;
const mean = eff.reduce((s, x) => s + x, 0) / (eff.length || 1);
const p50 = pct(50);
const p99 = pct(99);
const overpowered = clean
  .filter((r) => r.efficiency > p99)
  .sort((a, b) => b.efficiency - a.efficiency)
  .slice(0, 25);
const empty = results.filter((r) => r.empty);
const deadReactions = [...reactionCount].filter(([, n]) => n === 0).map(([id]) => id);
const rarelyClean = [...runeUse].filter(([, u]) => u.total > 0 && u.clean / u.total < 0.2);

// Средняя эффективность по рунам одного слота: форма — главный индикатор перекоса
// «область против одиночной цели», усилители и условия — проверка, не обязательны ли они.
function bySlot(list: Rune[], none: string): Map<string, { sum: number; n: number }> {
  const m = new Map<string, { sum: number; n: number }>();
  for (const r of clean) {
    const ids = r.chain.split('-');
    const keys = list.filter((x) => ids.includes(x.id)).map((x) => x.id);
    for (const k of keys.length ? keys : [none]) {
      const v = m.get(k) ?? { sum: 0, n: 0 };
      v.sum += r.efficiency;
      v.n++;
      m.set(k, v);
    }
  }
  return m;
}
const slotTable = (title: string, m: Map<string, { sum: number; n: number }>) => [
  `## Средняя эффективность: ${title}`,
  ``,
  `| Руна | Среднее | Чистых комбинаций |`,
  `|---|---|---|`,
  ...[...m].sort((a, b) => b[1].sum / b[1].n - a[1].sum / a[1].n).map(([k, v]) => `| ${k} | ${fmt(v.sum / v.n)} | ${fmt(v.n)} |`),
  ``,
];

const fmt = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const lines: string[] = [
  `# Автопроверка магии`,
  ``,
  `Дата: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · действий: до ${maxActions} · усилителей: до ${maxAmps} · время: ${fmt(elapsed)} с`,
  ``,
  `Сила заклинаний с условием — лучший случай (условие выполнено).`,
  ``,
  `## Итог`,
  ``,
  `| Показатель | Значение |`,
  `|---|---|`,
  `| Комбинаций проверено | ${fmt(results.length + crashes.length)} |`,
  `| Чистых (без побочек, не пустых) | ${fmt(clean.length)} (${fmt((clean.length / results.length) * 100)}%) |`,
  `| С побочным эффектом | ${fmt(results.filter((r) => r.backfires.length).length)} |`,
  `| Пустых результатов | ${fmt(empty.length)} |`,
  `| Падений кода | ${crashes.length} |`,
  `| Медленных (> ${SLOW_MS} мс) | ${slow.length} |`,
  `| Эффективность (сила/энергия): среднее · медиана · 99-й перцентиль | ${fmt(mean)} · ${fmt(p50)} · ${fmt(p99)} |`,
  ``,
  `## Слишком дешёвые и сильные (выше 99-го перцентиля), топ-25`,
  ``,
  `| Цепочка | Энергия | Сила | Эффективность | × медианы |`,
  `|---|---|---|---|---|`,
  ...overpowered.map((r) => `| \`${r.chain}\` | ${r.cost} | ${r.totalPower} | ${r.efficiency} | ${fmt(r.efficiency / p50)} |`),
  ``,
  ...slotTable('формы', bySlot(book.forms, '(без формы)')),
  ...slotTable('усилители', bySlot(book.amplifiers, '(без усилителя)')),
  ...slotTable('условия', bySlot(book.conditions, '(без условия)')),
  `## Побочные эффекты`,
  ``,
  `| Эффект | Сколько раз |`,
  `|---|---|`,
  ...[...backfireCount].sort((a, b) => b[1] - a[1]).map(([id, n]) => `| ${id} | ${fmt(n)} |`),
  ``,
  `## Реакции`,
  ``,
  `| Реакция | Срабатываний |`,
  `|---|---|`,
  ...[...reactionCount].sort((a, b) => b[1] - a[1]).map(([id, n]) => `| ${id} | ${fmt(n)} |`),
  ``,
  deadReactions.length
    ? `**Мёртвые реакции** (не срабатывают ни в одном заклинании, только в мире): ${deadReactions.join(', ')}`
    : `Все реакции достижимы из заклинаний.`,
  ``,
  `## Руны, которые редко работают чисто (< 20% комбинаций)`,
  ``,
  rarelyClean.length
    ? rarelyClean.map(([id, u]) => `- ${id}: ${fmt((u.clean / u.total) * 100)}% чистых`).join('\n')
    : `Нет.`,
  ``,
  `## Пустые результаты (примеры)`,
  ``,
  ...empty.slice(0, 10).map((r) => `- \`${r.chain}\``),
  ``,
];
if (crashes.length) lines.push(`## Падения`, ``, ...crashes.slice(0, 20).map((c) => `- \`${c.chain}\`: ${c.error}`), ``);
if (slow.length) lines.push(`## Медленные`, ``, ...slow.slice(0, 20).map((s) => `- \`${s.chain}\`: ${fmt(s.ms)} мс`), ``);

const outDir = join(import.meta.dirname, '..', 'reports');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, 'autocheck.md');
writeFileSync(outFile, lines.join('\n'));

console.log(
  `Проверено ${fmt(results.length)} комбинаций за ${fmt(elapsed)} с: чистых ${fmt(clean.length)}, ` +
    `пустых ${fmt(empty.length)}, падений ${crashes.length}, перекосов ${overpowered.length}.`,
);
console.log(`Отчёт: ${outFile}`);
process.exit(crashes.length ? 1 : 0);
