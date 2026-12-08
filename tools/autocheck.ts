// Автопроверка баланса (блок 2.7 плана): перебирает все цепочки и пишет отчёт
// в reports/autocheck.md — слишком дешёвые и сильные, пустые, «зависания», мёртвый контент.
//   npm run autocheck                          — 1 действие, до 1 усилителя на уровнях −3, −1, +1, +3, любое условие (~6,5 млн)
//   npm run autocheck -- --levels=all            — все уровни шкалы
//   npm run autocheck -- --actions=2 --amps=0    — до 2 действий без усилителей
// Сила с условием считается по лучшему случаю (условие выполнено).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cast, formatChain, loadRuneBook, parseChain } from '../src/magic/index.ts';
import type { CastResult, Rune } from '../src/magic/index.ts';

const arg = (name: string, def: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? def);
const maxActions = arg('actions', 1);
const maxAmps = arg('amps', 1);
// Уровни шкалы усилителей для перебора: --levels=-3,-1,1,3 (по умолчанию) или --levels=all.
const levelsArg = process.argv.find((a) => a.startsWith('--levels='))?.split('=')[1] ?? '-3,-1,1,3';
const SLOW_MS = 5;
const book = loadRuneBook();

/** Все последовательности из list длиной от min до max. */
function* seqs<T>(list: T[], min: number, max: number, prefix: T[] = []): Generator<T[]> {
  if (prefix.length >= min) yield prefix;
  if (prefix.length === max) return;
  for (const x of list) yield* seqs(list, min, max, [...prefix, x]);
}
const { amplifierLevelMin: lo, amplifierLevelMax: hi } = book.rules;
const LEVELS =
  levelsArg === 'all'
    ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((l) => l !== 0)
    : levelsArg.split(',').map(Number).filter((l) => l !== 0 && l >= lo && l <= hi);
const ampVariants = book.amplifiers.flatMap((a) => LEVELS.map((level) => ({ rune: a as Rune, level })));
const ampSeqs = [...seqs(ampVariants, 0, maxAmps)];
const actSeqs = [...seqs(book.actions, 1, maxActions)];

// Результаты не храним (их миллионы) — считаем статистику на лету.
type Top = { chain: string; cost: number; totalPower: number; efficiency: number };
const TOP_N = 25;
const top: Top[] = [];
const effs: number[] = [];
const emptyExamples: string[] = [];
const slow: { chain: string; ms: number }[] = [];
const backfireCount = new Map<string, number>();
const reactionCount = new Map<string, number>(book.reactions.map((r) => [r.id, 0]));
const runeUse = new Map<string, { clean: number; total: number }>(book.all.map((r) => [r.id, { clean: 0, total: 0 }]));
const crashes: { chain: string; error: string }[] = [];
type Acc = Map<string, { sum: number; n: number }>;
const slots = { form: new Map() as Acc, amp: new Map() as Acc, cond: new Map() as Acc };
const addSlot = (m: Acc, key: string, eff: number) => {
  const v = m.get(key) ?? { sum: 0, n: 0 };
  v.sum += eff;
  v.n++;
  m.set(key, v);
};
let total = 0;
let cleanCount = 0;
let backfiredCount = 0;
let emptyCount = 0;

const t0 = performance.now();
for (const e of book.energies)
  for (const o of [undefined, ...book.objects])
    for (const f of [undefined, ...book.forms])
      for (const amps of ampSeqs)
      for (const acts of actSeqs)
      for (const c of [undefined, ...book.conditions])
        for (const t of book.targets) {
          const runes = [e, o, f, ...amps.map((a) => a.rune), ...acts, c, t].filter(Boolean) as Rune[];
          const levels = [e, o, f].filter(Boolean).map(() => undefined as number | undefined)
            .concat(amps.map((a) => a.level), acts.map(() => undefined), c ? [undefined] : [], [undefined]);
          const chain = formatChain(runes, levels);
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
          total++;
          if (r.backfires.length) backfiredCount++;
          if (r.empty) {
            emptyCount++;
            if (emptyExamples.length < 10) emptyExamples.push(chain);
          }
          for (const b of r.backfires) backfireCount.set(b.id, (backfireCount.get(b.id) ?? 0) + 1);
          for (const x of r.reactions) reactionCount.set(x.id, (reactionCount.get(x.id) ?? 0) + 1);
          for (const rune of runes) {
            const u = runeUse.get(rune.id)!;
            u.total++;
            if (r.clean) u.clean++;
          }
          if (!r.clean) continue;
          cleanCount++;
          effs.push(r.efficiency);
          // Средняя эффективность по слотам: форма — индикатор перекоса «область против одиночной цели»;
          // усилители — с уровнем, чтобы было видно, какая точка шкалы перекошена.
          addSlot(slots.form, f?.id ?? '(без формы)', r.efficiency);
          if (amps.length) for (const a of amps) addSlot(slots.amp, `${a.rune.id}:${a.level > 0 ? '+' : ''}${a.level}`, r.efficiency);
          else addSlot(slots.amp, '(без усилителя)', r.efficiency);
          addSlot(slots.cond, c?.id ?? '(без условия)', r.efficiency);
          if (top.length < TOP_N || r.efficiency > top[top.length - 1].efficiency) {
            top.push({ chain, cost: r.cost, totalPower: r.totalPower, efficiency: r.efficiency });
            top.sort((a, b) => b.efficiency - a.efficiency);
            if (top.length > TOP_N) top.pop();
          }
        }
const elapsed = (performance.now() - t0) / 1000;

effs.sort((a, b) => a - b);
const pct = (p: number) => effs[Math.min(effs.length - 1, Math.floor((p / 100) * effs.length))] ?? 0;
const mean = effs.reduce((s, x) => s + x, 0) / (effs.length || 1);
const p50 = pct(50);
const p99 = pct(99);
const aboveP99 = effs.length - effs.findIndex((x) => x > p99);
const overpowered = top.filter((r) => r.efficiency > p99);
const deadReactions = [...reactionCount].filter(([, n]) => n === 0).map(([id]) => id);
const rarelyClean = [...runeUse].filter(([, u]) => u.total > 0 && u.clean / u.total < 0.2);

const slotTable = (title: string, m: Acc) => [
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
  `Сила заклинаний с условием — лучший случай (условие выполнено). Уровни усилителей: ${LEVELS.join(', ')}.`,
  ``,
  `## Итог`,
  ``,
  `| Показатель | Значение |`,
  `|---|---|`,
  `| Комбинаций проверено | ${fmt(total + crashes.length)} |`,
  `| Чистых (без побочек, не пустых) | ${fmt(cleanCount)} (${fmt((cleanCount / total) * 100)}%) |`,
  `| С побочным эффектом | ${fmt(backfiredCount)} |`,
  `| Пустых результатов | ${fmt(emptyCount)} |`,
  `| Выше 99-го перцентиля эффективности | ${fmt(aboveP99)} |`,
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
  ...slotTable('формы', slots.form),
  ...slotTable('усилители по уровням шкалы', slots.amp),
  ...slotTable('условия', slots.cond),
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
  ...emptyExamples.map((c) => `- \`${c}\``),
  ``,
];
if (crashes.length) lines.push(`## Падения`, ``, ...crashes.slice(0, 20).map((c) => `- \`${c.chain}\`: ${c.error}`), ``);
if (slow.length) lines.push(`## Медленные`, ``, ...slow.slice(0, 20).map((s) => `- \`${s.chain}\`: ${fmt(s.ms)} мс`), ``);

const outDir = join(import.meta.dirname, '..', 'reports');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, 'autocheck.md');
writeFileSync(outFile, lines.join('\n'));

console.log(
  `Проверено ${fmt(total)} комбинаций за ${fmt(elapsed)} с: чистых ${fmt(cleanCount)}, ` +
    `пустых ${fmt(emptyCount)}, падений ${crashes.length}, выше 99-го перцентиля ${fmt(aboveP99)}.`,
);
console.log(`Отчёт: ${outFile}`);
process.exit(crashes.length ? 1 : 0);
