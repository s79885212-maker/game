// Оружие + магия (этап О3, vision §22): руки и стабильность, предметы мага, броня реагирует по свойствам.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { castAsMage, castSpell, createItemRules, gearFor, loadMagicKit, newMage } from '../src/spell/index.ts';
import { createDefense, validateWarrior } from '../src/world/defense.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { makeWalker } from '../src/world/walk.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom } from '../src/world/combat.ts';
import type { CombatData, CombatEvent } from '../src/world/combat.ts';
import { loadArea, loadCombat, loadEffects, loadKnownTags, loadProps, loadTerrainParams, loadWarrior } from '../src/world/load.ts';
import { createCaster } from '../src/spell/index.ts';

const kit = loadMagicKit();
const w = loadWarrior();
const busy = kit.book.stability.penalties.hands.busy;
const FIRE = 'FLAME:10-ORB-THROW-FORWARD';

test('О3: у каждого вида оружия сказано, сколько рук он занимает; у посоха есть предмет', () => {
  for (const k of kit.kinds) assert.ok(k.hands === 1 || k.hands === 2, k.id);
  assert.equal(kit.kinds.find((k) => k.id === 'sword')!.hands, 1);
  assert.equal(kit.kinds.find((k) => k.id === 'greatsword')!.hands, 2);
  const staff = kit.weapons.find((x) => x.focus)!;
  assert.ok(kit.items.items.some((it) => it.id === staff.focus), 'посох — оружие и предмет мага сразу');
  // Ошибки в items.json ловятся при загрузке.
  const bad = structuredClone({ maxRings: 2, items: kit.items.items });
  bad.items[0].aspect = 'нет_такого';
  assert.throws(() => createItemRules(bad, Object.keys(kit.book.world.aspects)), /нет_такого/);
});

test('О3: одноручное — колдуешь свободно, двуручное и лук — стабильность ниже', () => {
  const free = castSpell(FIRE, kit.book).stability;
  const sword = castSpell(FIRE, kit.book, { gear: kit.gear('SWORD', []) });
  const great = castSpell(FIRE, kit.book, { gear: kit.gear('GREATSWORD', []) });
  const bow = castSpell(FIRE, kit.book, { gear: kit.gear('BOW', []) });
  assert.equal(sword.stability, free, 'меч в одной руке — штрафа нет');
  assert.equal(kit.gear('SHIELD', []).busyHands, null, 'щит в одной руке — вторая свободна');
  assert.ok(Math.abs(free - great.stability - busy) < 0.011, `двуручник −${busy}: ${free} → ${great.stability}`);
  assert.ok(great.stabilityParts.some((p) => p.text.includes('Двуручник')), 'в разбивке видно, почему');
  assert.ok(bow.stability < free);
  // Сила от рук не меняется — только стабильность.
  assert.equal(great.power, castSpell(FIRE, kit.book).power);
});

test('О3: предметы мага — стабильность, контроль, мана и склонность к аспекту', () => {
  const plain = castSpell(FIRE, kit.book, { gear: kit.gear('SWORD', []) });
  const wand = kit.gear('SWORD', ['EMBER_WAND']);
  assert.equal(wand.busyHands, null);
  const withWand = castSpell(FIRE, kit.book, { gear: wand });
  assert.ok(withWand.stability > plain.stability, 'жезл держит заклинание ровнее');
  assert.ok(withWand.power > plain.power, 'жезл углей — огонь сильнее (аспект жара)');
  assert.ok(withWand.powerParts.some((p) => p.text.includes('Жезл углей')));
  // Склонность — только к своему аспекту: водяное заклинание жезл углей не усиливает.
  const WATER = 'MOIST:10-WATER-ORB-THROW-FORWARD';
  assert.equal(castSpell(WATER, kit.book, { gear: wand }).power, castSpell(WATER, kit.book).power);
  // Контроль: предметы прибавляют к контролю мага — штраф «контроль мага» меньше.
  const ctl = (c: ReturnType<typeof castSpell>) => c.stabilityParts.find((p) => p.text.startsWith('контроль мага'))?.value ?? 0;
  const ring = castSpell(FIRE, kit.book, { control: 0, gear: kit.gear(null, ['FOCUS_RING']) });
  assert.ok(ctl(ring) < ctl(castSpell(FIRE, kit.book, { control: 0 })), 'кольцо сосредоточения — точнее');
  assert.ok(ring.stabilityParts.some((p) => p.text.includes('предметы +10%')));
  // Мана предметов — к запасу.
  const rings = kit.gear(null, ['TIDE_RING', 'STORM_RING']);
  assert.equal(rings.mana, 18);
  assert.equal(kit.pool(0, rings.mana).max, kit.pool(0).max + 18);
  // Через castAsMage предметы тоже доходят до каста.
  const mage = newMage(kit.mastery);
  assert.ok(castAsMage(FIRE, mage, kit.book, kit.mastery, { gear: wand }).power > castAsMage(FIRE, mage, kit.book, kit.mastery).power);
});

test('О3: предмет, который не влез в руки, не действует; посох — свободная рука для магии', () => {
  const bow = kit.gear('BOW', ['EMBER_WAND']);
  assert.equal(bow.items.length, 0);
  assert.match(bow.off[0].why, /Лук/);
  assert.equal(bow.busyHands, 'Лук', 'жезл не влез — руки всё так же заняты');
  const staff = kit.gear('STAFF', []);
  assert.equal(staff.busyHands, null, 'посох в обеих руках — сам предмет мага');
  assert.ok(castSpell(FIRE, kit.book, { gear: staff }).stability > castSpell(FIRE, kit.book).stability);
  // Колец — не больше maxRings.
  const r = gearFor(kit.items, null, ['TIDE_RING', 'FOCUS_RING', 'STORM_RING']);
  assert.equal(r.items.length, kit.items.maxRings);
  assert.match(r.off[0].why, /колец/);
});

test('О3: броня реагирует по свойствам — металл проводит ток и греется, кожа — нет', () => {
  assert.deepEqual(validateWarrior(w, new Set(Object.keys(loadCombat().states)), new Set(loadKnownTags()), new Set(Object.keys(kit.book.world.props))), []);
  const d = createDefense(w, { tagsOf: kit.propTags });
  d.setArmor('leather');
  assert.deepEqual(d.armorTags(), []);
  d.setArmor('chain');
  assert.ok(d.armorTags().includes('conductive'), 'кольчуга проводит ток');
  assert.ok(kit.react(['charged'], d.armorTags()).some((r) => r.id === 'chain'), 'молния по металлу — цепная');
  assert.ok(kit.react(['hot'], d.armorTags()).some((r) => r.adds.includes('molten')), 'жар по металлу — раскаляется');
  // Без tagsOf у брони меток нет (как было до О3).
  assert.deepEqual(createDefense(w).armorTags(), []);
  const bad = structuredClone(w);
  bad.armor.list[2].props = { нет_такого: 1 };
  assert.equal(validateWarrior(bad, new Set(Object.keys(loadCombat().states)), new Set(loadKnownTags()), new Set(Object.keys(kit.book.world.props))).length, 1);
});

// ---------- в бою: заклинание врага по герою в кольчуге ----------
const area = loadArea();
const params = loadTerrainParams();
const pp = loadProps();
const terrain = generateTerrain(area, params);
const props = placeProps(area, terrain, pp);

/** Чужой маг кастует одно заклинание chain в героя в броне armor; первый удар по герою. */
function mageHits(chain: string, armor: string) {
  const base = loadCombat();
  const mage = base.enemies.find((e) => e.id === 'rune_mage')!;
  const data: CombatData = { ...base, enemies: [{ ...mage, spells: [{ chain }] }], camps: base.camps.filter((c) => c.units.some((u) => u.kind === 'rune_mage')) };
  const defense = createDefense(w, { tagsOf: kit.propTags });
  defense.setArmor(armor);
  const magic = createWorldMagic(area, terrain, props, pp, loadEffects(), kit.react);
  const walker = makeWalker(area, terrain, params, props, pp, magic);
  const combat = createCombat(area, data, walker, {
    tagsAt: magic.tagsAt,
    harmAt: () => null,
    spell: (c) => {
      const e = kit.forEnemy(c);
      return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
    },
    pool: () => createCaster(kit.pool()),
    react: kit.react,
    defense,
  });
  const foe = combat.enemies.list[0];
  let at: [number, number] = [foe.x + 9, foe.z];
  for (let a = 0; a < 6.3 && !walker.canStand(...at); a += 0.2) at = [foe.x + Math.cos(a) * 9, foe.z + Math.sin(a) * 9];
  for (let T = 0.1; T < 20; T += 0.05) {
    for (const ev of combat.update(T, 0.05, at[0], at[1], foe.x - at[0], foe.z - at[1])) {
      if (ev.type === 'heroHit') return ev as CombatEvent & { type: 'heroHit' };
    }
  }
  throw new Error('маг так и не попал');
}

test('О3 в бою: молния врага по кольчуге бьёт сильнее, огонь раскаляет металл', () => {
  const ZAP = 'MOIST-WATER-ORB-CHARGE-THROW-CHOSEN';
  const leather = mageHits(ZAP, 'leather');
  const chain = mageHits(ZAP, 'chain');
  assert.ok(chain.amount > leather.amount, `кольчуга проводит ток: ${chain.amount} > ${leather.amount}`);
  assert.ok(chain.parts.some((p) => p.startsWith('Кольчуга:')), `видно, что виновата броня: ${chain.parts.join('; ')}`);
  const fire = mageHits('FLAME-ORB-THROW-FORWARD', 'plate');
  assert.ok(fire.states.includes('molten'), `латы раскалились: ${fire.states.join(', ')}`);
});
