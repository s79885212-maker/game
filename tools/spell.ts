// Заклинание новой магии из терминала: разбор, выполнение по шагам, цена, сила, стабильность (М1–М3):
//   npm run spell -- "MOIST:15-WATER-ORB-COOL-THROW-FORWARD"
//   npm run spell -- "MOIST-WATER-ORB-THROW-FORWARD" --near=water --absent=heat   — окружение мага
//   npm run spell -- "FLAME:30-ORB-POWER:2-THROW-FORWARD" --mastery=0.5 --control=0.8 --available=40 --seed=7
//      мастерство и контроль 0…1, сколько маны у мага, seed — бросок на сбой
//   npm run spell -- "FLAME:10-ORB-THROW-FORWARD" --weapon=GREATSWORD --items=EMBER_WAND,TIDE_RING
//      оружие в руках (weapons.json) и предметы мага (magic/items.json): руки, стабильность, склонность (этап О3)
//   npm run spell -- --blocks        — список всех блоков

import { castSpell, describeSteps, describeThing, loadBlockBook, loadMagicKit, parseSpell } from '../src/spell/index.ts';
import type { Gear } from '../src/spell/index.ts';
import type { Stage } from '../src/spell/index.ts';

const STAGE_NAMES: Record<Stage, string> = {
  energy: 'Энергия',
  object: 'Объект',
  phenomenon: 'Явление',
  direction: 'Направление',
  amplifier: 'Усилитель',
  modifier: 'Модификатор',
  condition: 'Условие',
};

const args = process.argv.slice(2);
const listArg = (name: string) => args.find((a) => a.startsWith(name + '='))?.slice(name.length + 1).split(',').filter(Boolean);
const book = loadBlockBook();

if (args.includes('--blocks')) {
  for (const stage of Object.keys(STAGE_NAMES) as Stage[]) {
    console.log(`\n${STAGE_NAMES[stage]}:`);
    for (const b of book.blocks.filter((x) => x.stage === stage)) console.log(`  ${b.id.padEnd(9)} ${b.name} — ${b.text}`);
  }
  process.exit(0);
}

const chain = args.filter((a) => !a.startsWith('--')).join(' ');
if (!chain) {
  console.log('Использование: npm run spell -- "MOIST:15-WATER-ORB-COOL-THROW-FORWARD"   (список блоков: --blocks)');
  process.exit(1);
}

const s = parseSpell(chain, book);
const num = (name: string) => {
  const v = args.find((a) => a.startsWith(name + '='))?.slice(name.length + 1);
  return v === undefined ? undefined : Number(v);
};
// Оружие и предметы мага (этап О3): kit нужен только для них — без флагов не грузится.
const weaponArg = args.find((a) => a.startsWith('--weapon='))?.slice(9);
const itemsArg = listArg('--items');
let gear: Gear | undefined;
if (weaponArg || itemsArg) {
  const kit = loadMagicKit();
  if (weaponArg && !kit.weapons.some((w) => w.id === weaponArg)) {
    console.log(`Нет оружия ${weaponArg}. Есть: ${kit.weapons.map((w) => w.id).join(', ')}`);
    process.exit(1);
  }
  for (const id of itemsArg ?? []) if (!kit.items.items.some((it) => it.id === id)) console.log(`Нет предмета ${id}. Есть: ${kit.items.items.map((it) => it.id).join(', ')}`);
  gear = kit.gear(weaponArg ?? null, itemsArg ?? []);
}
const c = castSpell(s, book, {
  gear,
  env: { near: listArg('--near'), absent: listArg('--absent') },
  mastery: num('--mastery'),
  control: num('--control'),
  available: num('--available'),
  seed: num('--seed'),
});
const run = c.run;
const parts = (ps: { text: string; value: number }[]) => ps.map((p) => (p.value ? `${p.text} ${p.value}` : p.text)).join(', ');
console.log(`\n✦ ${s.canonical || '(пусто)'}`);
if (gear) {
  console.log(`  в руках: ${weaponArg ?? 'ничего'}${gear.busyHands ? ' — обе руки заняты' : ''}; действуют: ${gear.items.map((it) => it.name).join(', ') || '—'}${gear.mana ? ` (мана +${gear.mana})` : ''}`);
  for (const o of gear.off) console.log(`    не действует ${o.item.name}: ${o.why}`);
}
console.log(`  шаги: ${describeSteps(s) || '—'}`);
console.log('  по шагам:');
for (const e of run.events) console.log(`    ${e.step + 1}. ${e.text}`);
if (run.things.length) {
  console.log('  итог:');
  for (const t of run.things) {
    const extra = [t.motion ? `движение ${t.motion}` : '', t.aim ? `направление ${t.aim}` : '', Object.keys(t.pending).length ? `ждёт цель: ${JSON.stringify(t.pending)}` : '']
      .filter(Boolean)
      .join(', ');
    console.log(`    ${t.id}: ${describeThing(book, t)}${extra ? ` — ${extra}` : ''}`);
  }
}
console.log(`  цена: ${c.cost} маны  (${parts(c.costParts)})`);
console.log(`  сила: ${c.power}  (${parts(c.powerParts) || '—'})`);
for (const p of c.phenomena) {
  const extra = [p.size !== 1 ? `размер ×${p.size}` : '', p.duration !== 1 ? `время ×${p.duration}` : ''].filter(Boolean).join(', ');
  console.log(`    ${p.name}: сила ${p.power}${extra ? `, ${extra}` : ''}`);
}
if (c.condition) console.log(`  условие: сработало ×${c.condition.metMul}, нет ×${c.condition.missMul}`);
const bar = '█'.repeat(Math.round(c.stability * 20)).padEnd(20, '░');
console.log(`  стабильность: ${bar} ${Math.round(c.stability * 100)}%  (шанс сбоя ${Math.round(c.failChance * 100)}%)`);
console.log(`  время каста: ${c.castTime} с`);
for (const p of c.stabilityParts) console.log(`    ${p.value > 0 ? '−' : '+'}${Math.round(Math.abs(p.value) * 100)}%  ${p.text}`);
if (c.fizzled) console.log('  ✗ не хватает маны — заклинание не срабатывает');
if (c.failure) console.log(`  ✗ СБОЙ «${c.failure.kind.name}»: ${c.failure.text}`);
else if (num('--seed') !== undefined && !c.fizzled) console.log('  ✓ сработало без сбоя');
console.log('');
