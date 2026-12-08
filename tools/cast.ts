// Быстрая проверка заклинания из терминала:
//   npm run cast -- "FIRE-WOOD-BOLT-BURN-ENEMY"
//   npm run cast -- "FIRE-WOOD-BOLT-BURN-ENEMY" --mastery=FIRE:0.8,BURN:0.5

import { cast, loadRuneBook } from '../src/magic/index.ts';

const args = process.argv.slice(2);
const chain = args.filter((a) => !a.startsWith('--')).join(' ');
const masteryArg = args.find((a) => a.startsWith('--mastery='))?.slice('--mastery='.length);
const mastery = Object.fromEntries(
  (masteryArg ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => {
      const [id, v] = p.split(':');
      return [id.toUpperCase(), Number(v)];
    }),
);

if (!chain) {
  console.log('Использование: npm run cast -- "FIRE-WOOD-BOLT-BURN-ENEMY" [--mastery=FIRE:0.8]');
  process.exit(1);
}

const book = loadRuneBook();
const r = cast(chain, book, { mastery });

console.log(`\n✦ ${r.chain}`);
console.log(`  энергия: ${r.cost} / ${book.rules.capacity}`);
const n = r.targets;
const targetsWord = n % 10 === 1 && n % 100 !== 11 ? 'цель' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'цели' : 'целей';
console.log(`  сила: ${r.powerPerTarget} × ${n} ${targetsWord} = ${r.totalPower}  (эффективность ${r.efficiency})`);
if (r.reactions.length) console.log(`  реакции: ${r.reactions.map((x) => x.name).join(', ')}`);
if (r.tags.length) console.log(`  метки: ${r.tags.join(', ')}`);
for (const b of r.backfires) console.log(`  ⚠ ${b.name}: ${b.text}`);
for (const d of r.diagnostics) console.log(`  ✗ ${d.message}`);
if (r.empty && !r.backfires.length) console.log('  ∅ заклинание ничего не делает');
if (r.visual) {
  const v = r.visual;
  console.log(`  визуал: ${v.color} ${v.particles}, форма ${v.geometry}, движение ${v.motion.join(' → ')}, масштаб ${v.scale}`);
}
console.log();
