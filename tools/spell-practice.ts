// Проверка прокачки практикой и ржавчины (этап М5): гоняет одно заклинание по сценариям тренировки.
//   npm run spell:practice [-- "ЦЕПОЧКА"]  → reports/spell-practice.md
//
// Сценарии: спам одного манекена, пустота, разные места и цели, «всё сразу» (сложнее + учитель),
// хорошая тренировка → спам → снова хорошая (ржавчина и быстрое возвращение), разный талант.
// В конце — проверки замысла (vision §11, §12): если какая-то не выполнена, числа в mastery.json перекошены.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { castAsMage, loadBlockBook, loadMasteryRules, mageStats, newMage, practice, spellMastery } from '../src/spell/index.ts';
import type { MageState, PracticeCase } from '../src/spell/index.ts';

const book = loadBlockBook();
const rules = loadMasteryRules();
const chain = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'MOIST:10-WATER-ORB-COOL-THROW-FORWARD';
const N = 60;

const places = ['мост', 'болото', 'лес', 'луг', 'руины', 'дегтярня', 'обрыв'];
const targets = ['волк', 'река', 'разбойник', 'заросли', 'огонь'];
const spam: PracticeCase = { place: 'двор', target: 'манекен' };
const varied = (i: number, lvl: number): PracticeCase => ({ place: places[i % places.length], target: targets[i % targets.length], difficulty: lvl });
const combo = (i: number, lvl: number): PracticeCase => ({ ...varied(i, lvl), difficulty: lvl + 1, teacher: 'master' });

interface Run {
  name: string;
  levels: number[];
  xp: number[];
  state: MageState;
  firstAt: (number | null)[];
}

function run(name: string, n: number, pick: (i: number, st: MageState) => PracticeCase, talent?: number, state?: MageState): Run {
  const st = state ?? newMage(rules, talent);
  const levels: number[] = [];
  const xp: number[] = [];
  const firstAt: (number | null)[] = rules.levels.xp.map(() => null);
  for (let i = 0; i < n; i++) {
    const r = practice(st, chain, pick(i, st), book, rules);
    levels.push(r.level);
    xp.push(r.xp);
    if (firstAt[r.level] === null) firstAt[r.level] = i + 1;
  }
  return { name, levels, xp, state: st, firstAt };
}

const lvl = (st: MageState) => mageStats(st, rules).level;
const runs = [
  run('Спам одного манекена', N, () => spam),
  run('Пустота', N, () => ({ place: 'нигде', target: 'воздух', empty: true })),
  run('Разные места и цели', N, (i, st) => varied(i, lvl(st))),
  run('Всё сразу: сложнее + мастер', N, (i, st) => combo(i, lvl(st))),
  run('Талант 0,5 (разные места)', N, (i, st) => varied(i, lvl(st)), 0.5),
  run('Талант 2 (разные места)', N, (i, st) => varied(i, lvl(st)), 2),
];

// Ржавчина: 40 хороших, 20 спама, 40 снова хороших.
const rustState = newMage(rules);
const good1 = run('хорошо', 40, (i, st) => varied(i, lvl(st)), undefined, rustState);
const peak = Math.max(...good1.xp);
const spammed = run('спам', 20, () => spam, undefined, rustState);
const bottom = Math.min(...spammed.xp);
const good2 = run('снова хорошо', 40, (i, st) => varied(i + 40, lvl(st)), undefined, rustState);
const backAt = good2.xp.findIndex((x) => x >= peak) + 1;
const firstReach = good1.xp.findIndex((x) => x >= bottom + (peak - bottom)) + 1;
const climbFirst = good1.xp.findIndex((x) => x >= bottom) + 1;

const out: string[] = [];
const n1 = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',');
out.push('# Прокачка практикой и ржавчина', '');
out.push(`Сгенерировано \`npm run spell:practice\`. Заклинание: \`${chain}\`. Применений в сценарии: ${N}. Числа — \`data/magic/mastery.json\`.`, '');
out.push('## Сценарии', '');
out.push(`| сценарий | уровень в конце | опыт | ${rules.levels.name.slice(1).map((x, i) => `«${x}» на`).join(' | ')} |`);
out.push(`|---|---|---|${rules.levels.name.slice(1).map(() => '---').join('|')}|`);
for (const r of runs) {
  const L = r.levels[r.levels.length - 1];
  out.push(`| ${r.name} | ${L} — ${rules.levels.name[L]} | ${n1(r.xp[r.xp.length - 1])} | ${r.firstAt.slice(1).map((x) => (x ? `${x}-м` : '—')).join(' | ')} |`);
}
out.push('');
out.push('## Что даёт мастерство', '');
out.push('| сценарий | мастерство | уровень мага | цена | сила | стабильность | каст, с | вид |', '|---|---|---|---|---|---|---|---|');
const fresh = castAsMage(chain, newMage(rules), book, rules);
out.push(`| новое заклинание | 0% | 0 | ${n1(fresh.cost)} | ${n1(fresh.power)} | ${Math.round(fresh.stability * 100)}% | ${n1(fresh.castTime)} | ${rules.levels.look[0]} |`);
for (const r of runs) {
  const m = spellMastery(r.state, chain, book, rules);
  const c = castAsMage(chain, r.state, book, rules);
  out.push(`| ${r.name} | ${Math.round(m.mastery * 100)}% | ${lvl(r.state)} | ${n1(c.cost)} | ${n1(c.power)} | ${Math.round(c.stability * 100)}% | ${n1(c.castTime)} | ${m.look} |`);
}
out.push('');
out.push('## Ржавчина', '');
out.push(`40 хороших применений → лучший опыт **${n1(peak)}**. 20 раз спам → опыт упал до **${n1(bottom)}** (порог — ${Math.round(rules.rust.floor * 100)}% лучшего = ${n1(peak * rules.rust.floor)}).`);
out.push(`Снова хорошая тренировка → лучший опыт вернулся за **${backAt || 'не вернулся за 40'}** применений. В первый раз путь от ${n1(bottom)} до ${n1(peak)} занял ${firstReach - climbFirst} применений.`, '');

const checks: [string, boolean][] = [
  ['Разные места и цели учат быстрее спама', runs[2].xp.at(-1)! > runs[0].xp.at(-1)! * 2],
  ['Пустота не учит', runs[1].xp.at(-1)! === 0],
  ['«Всё сразу» быстрее, чем просто разные места', runs[3].xp.at(-1)! > runs[2].xp.at(-1)!],
  ['Талант ускоряет учёбу', runs[5].xp.at(-1)! > runs[2].xp.at(-1)! && runs[2].xp.at(-1)! > runs[4].xp.at(-1)!],
  ['Спам ржавит заклинание', bottom < peak],
  ['Ржавчина не ниже порога', bottom >= peak * rules.rust.floor - 0.01],
  ['Возвращается быстрее, чем росло впервые', backAt > 0 && backAt < firstReach - climbFirst],
  ['Мастерство делает заклинание дешевле, сильнее, стабильнее и быстрее', (() => {
    const c = castAsMage(chain, runs[3].state, book, rules);
    return c.cost < fresh.cost && c.power > fresh.power && c.stability > fresh.stability && c.castTime < fresh.castTime;
  })()],
];
out.push('## Проверки замысла', '', ...checks.map(([t, ok]) => `- ${ok ? '✅' : '❌'} ${t}`), '');

const dir = join(import.meta.dirname, '..', 'reports');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'spell-practice.md'), out.join('\n'), 'utf8');
console.log(`Отчёт: reports/spell-practice.md`);
for (const [t, ok] of checks) console.log(`${ok ? 'ok ' : 'НЕТ'} ${t}`);
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
