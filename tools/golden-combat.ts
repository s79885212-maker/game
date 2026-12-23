// Golden-файл мира и боя: эталон TypeScript для сверки с C#-ядром (Runtime/Core/World/, тесты CombatGoldenTests.cs).
//   npm run golden:combat  → build/golden/combat.json
//
// Что внутри:
//   walking   — правило шага (без магии и в изменённом мире), поиск путей (tools/golden/walking.ts);
//   ground    — магия на земле и объектах: касты, удары, время (ground.ts);
//   status, inner, defense, hero — состояния, мана воина, защита, здоровье (hero.ts);
//   spells, fights, allies — заклинания врагов, бой по шагам, призванные существа (fights.ts);
//   hunts     — охота волков на оленей: бой вместе с жизнью существ (hunts.ts);
//   puzzles   — решения всех головоломок по-настоящему;
//   errors    — порча effects.json, combat.json, warrior.json → что скажет проверка (combat-errors.ts).
// Детерминированно: ни времени, ни Math.random.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkPuzzles } from '../src/world/puzzles.ts';
import { loadValley } from './golden/valley.ts';
import { walkingCases } from './golden/walking.ts';
import { groundStories } from './golden/ground.ts';
import { defenseStories, heroStories, innerCases, statusStory } from './golden/hero.ts';
import { allyStories, enemySpellCases, fightStories } from './golden/fights.ts';
import { huntStories } from './golden/hunts.ts';
import { combatErrorCases } from './golden/combat-errors.ts';

const OUT = join(import.meta.dirname, '..', 'build', 'golden');
const v = loadValley();

const puzzles = checkPuzzles(v.area, v.terrain, v.params, v.props, v.pp, v.effects, v.kit.react, {
  spell: (chain) => v.kit.impact(chain),
  weapon: (id) => v.kit.weapon(id),
}).map((p) => ({
  puzzle: p.puzzle.id, closedLength: p.closedLength, straight: p.straight,
  solutions: p.solutions.map(({ solution, overlay, ...s }) => ({ ...s, text: solution.text, overlay: !!overlay })),
}));

const golden = {
  walking: walkingCases(v),
  ground: groundStories(v),
  status: statusStory(v),
  inner: innerCases(v),
  defense: defenseStories(v),
  hero: heroStories(v),
  spells: enemySpellCases(v),
  fights: fightStories(v),
  allies: allyStories(v),
  hunts: huntStories(v),
  puzzles,
  errors: combatErrorCases(v),
};

mkdirSync(OUT, { recursive: true });
const text = JSON.stringify(golden);
writeFileSync(join(OUT, 'combat.json'), text);
for (const h of golden.hunts) {
  const seen = new Set(h.log.flatMap((s) => [...s.events.map((e: any) => e.type), ...s.fauna.map((f: any) => `олень ${f[0]}`)]));
  console.log(`  охота «${h.name}»: ${[...seen].join(', ') || 'тихо'}`);
}
const events = new Map<string, number>();
const count = (type: string) => events.set(type, (events.get(type) ?? 0) + 1);
for (const f of golden.fights) {
  for (const s of f.steps) {
    for (const e of s.events) count(e.type);
    for (const e of s.ally) count(`ally ${e.type}`);
  }
}
console.log(`build/golden/combat.json: ${(text.length / 1e6).toFixed(1)} МБ; боёв ${golden.fights.length}, событий: ${[...events].map(([k, n]) => `${k} ${n}`).join(', ')}`);
