// Автопроверка баланса (блок 2.7 плана): перебирает все цепочки и пишет отчёт
// в reports/autocheck.md — слишком дешёвые и сильные, пустые, «зависания», мёртвый контент.
//   npm run autocheck              — 1 действие в цепочке (~37 000 комбинаций)
//   npm run autocheck -- --actions=2  — до 2 действий (~600 000 комбинаций)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cast, formatChain, loadRuneBook, parseChain } from '../src/magic/index.ts';
import type { ActionRune, CastResult, Rune } from '../src/magic/index.ts';

const maxActions = Number(process.argv.find((a) => a.startsWith('--actions='))?.split('=')[1] ?? 1);
const SLOW_MS = 5;
const book = loadRuneBook();

function* actionSeqs(n: number, prefix: ActionRune[] = []): Generator<ActionRune[]> {
  if (prefix.length > 0) yield prefix;
  if (prefix.length === n) return;
  for (const a of book.actions) yield* actionSeqs(n, [...prefix, a]);
}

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
      for (const acts of actionSeqs(maxActions))
        for (const t of book.targets) {
          const runes = [e, o, f, ...acts, t].filter(Boolean) as Rune[];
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

// Эффективность по формам — главный индикатор перекоса «область против одиночной цели».
const byForm = new Map<string, number[]>();
for (const r of clean) {
  const form = book.forms.find((f) => r.chain.split('-').includes(f.id))?.id ?? '(без формы)';
  byForm.set(form, [...(byForm.get(form) ?? []), r.efficiency]);
}
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

const fmt = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const lines: string[] = [
  `# Автопроверка магии`,
  ``,
  `Дата: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · действий в цепочке: до ${maxActions} · время: ${fmt(elapsed)} с`,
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
  `## Средняя эффективность по формам`,
  ``,
  `| Форма | Среднее | Чистых комбинаций |`,
  `|---|---|---|`,
  ...[...byForm]
    .sort((a, b) => avg(b[1]) - avg(a[1]))
    .map(([f, xs]) => `| ${f} | ${fmt(avg(xs))} | ${fmt(xs.length)} |`),
  ``,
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
