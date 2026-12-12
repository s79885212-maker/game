// Способности из каталога fiction.json, закрытые 12 дек: высшие блоки, яд, зачарование оружия (О3),
// двойник-иллюзия, временное воскрешение, антимагия.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAllies, specFromFallen } from '../src/world/allies.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { makeWalker } from '../src/world/walk.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom } from '../src/world/combat.ts';
import type { CombatEvent } from '../src/world/combat.ts';
import { loadArea, loadCombat, loadEffects, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { createCaster, enchantMove, loadMagicKit } from '../src/spell/index.ts';

const kit = loadMagicKit();
const data = loadCombat();
const wolfKind = data.enemies.find((k) => k.id === 'wolf')!;

function makeCombat() {
  const area = loadArea();
  const params = loadTerrainParams();
  const pp = loadProps();
  const t = generateTerrain(area, params);
  const props = placeProps(area, t, pp);
  const magic = createWorldMagic(area, t, props, pp, loadEffects(), kit.react);
  const walker = makeWalker(area, t, params, props, pp, magic);
  const combat = createCombat(area, data, walker, {
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: (chain) => {
      const e = kit.forEnemy(chain);
      return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
    },
    pool: () => createCaster(kit.pool()),
    react: kit.react,
  });
  return { combat, walker };
}

test('высшие блоки: маг ниже уровня держит Остановить и Воскресить хуже; с уровнем — штрафа нет', () => {
  const high = kit.book.stability.penalties.high;
  for (const id of ['STOP', 'RAISE']) assert.equal(kit.book.byId.get(id)!.high, true, id);
  const weak = kit.cast('TIME-STOP-SELF', { level: 0 }).spell;
  const strong = kit.cast('TIME-STOP-SELF', { level: high.minLevel }).spell;
  assert.ok(weak.stabilityParts.some((p) => /высший блок/.test(p.text)));
  assert.ok(!strong.stabilityParts.some((p) => /высший блок/.test(p.text)));
  assert.ok(Math.abs(strong.stability - weak.stability - high.minLevel * high.perLevelBelow) < 0.011);
  assert.ok(!kit.cast('FLAME-ORB-THROW-CHOSEN').spell.stabilityParts.some((p) => /высший/.test(p.text)), 'обычные блоки — без штрафа');
});

test('яд: отравленная цель теряет здоровье несколько секунд', () => {
  const dart = kit.cast('GROWTH-WOOD-ORB-SHARP-POISON-THROW-CHOSEN');
  assert.ok(dart.applies.some((a) => a.state === 'poisoned') && dart.powerPerTarget > 0);
  const { combat } = makeCombat();
  const wolf = combat.enemies.list.find((e) => e.id.startsWith('wolves:'))!;
  combat.enemies.addState(wolf, 'poisoned', 0);
  const hp = wolf.hp;
  // Маг далеко — волк спит, но яд жжёт (урон в секунду будит).
  for (let T = 0.05; T < 3; T += 0.05) combat.update(T, 0.05, wolf.x + 5, wolf.z);
  assert.ok(Math.abs(hp - wolf.hp - data.states.poisoned.dps * 3) < 1, `${hp} → ${wolf.hp}`);
});

test('зачарование оружия: огонь на клинке — удар сильнее, поджигает и реагирует с горючим', () => {
  const fire = kit.cast('FLAME-WEAPON');
  assert.deepEqual(fire.aim.aim, 'weapon');
  const e = fire.enchant!;
  assert.ok(e.tags.includes('hot') && e.applies.includes('burning') && e.bonus > 0 && e.seconds > 0);
  const sword = kit.weapon('SWORD')!;
  const plain = sword.move(0)!;
  const hot = enchantMove(plain, e, kit.reactions);
  const target = wolfKind.tags;
  const a = plain.hit(target);
  const b = hot.hit(target);
  assert.ok(b.damage > a.damage, `${b.damage} > ${a.damage}`);
  assert.ok(b.adds.includes('burning'));
  assert.ok(b.reactions.length > a.reactions.length, 'горячий клинок по горючему волку — реакция');
  assert.ok(e.bonus < fire.totalPower, 'на клинке слабее, чем само заклинание');
});

test('двойник-иллюзия: приманка с одним ударом здоровья, сама не бьёт', () => {
  const s = kit.cast('MIND-DOUBLE-FORWARD').summon!;
  assert.equal(s.illusion, true);
  assert.equal(s.damage, 0);
  const allies = createAllies(3);
  const { ally } = allies.summon(s, 0, 0, 0);
  const ev = [];
  for (let T = 0.05; T < 5; T += 0.05) ev.push(...allies.update(T, 0.05, { x: 0, z: 0 }, [{ id: 'x', x: 3, z: 0, alive: true }]));
  assert.equal(ev.filter((e) => e.type === 'strike' || e.type === 'windup').length, 0, 'не бьёт');
  assert.ok(Math.hypot(ally.x - 3, ally.z) < 2, 'бежит к врагу — отвлекает');
  assert.equal(allies.hurt(ally.id, 5), 1, 'первый удар развеивает');
});

test('временное воскрешение: дух павшего волка дерётся за мага, потом снова падает', () => {
  const r = kit.cast('VITA-RAISE-FORWARD').raise!;
  assert.ok(r.seconds > 0 && r.seconds <= kit.world.raise.maxSeconds);
  const spec = specFromFallen(wolfKind, r, kit.world.summon);
  assert.equal(spec.hp, Math.round(wolfKind.hp * r.hpShare));
  assert.equal(spec.damage, wolfKind.attack!.damage);
  const mage = specFromFallen({ ...wolfKind, attack: undefined }, r, kit.world.summon);
  assert.equal(mage.damage, r.touchDamage, 'маг без удара бьёт касанием');
  const allies = createAllies(3);
  const { ally } = allies.summon(spec, 0, 0, 0);
  const ev = [];
  for (let T = 0.05; T < r.seconds + 1; T += 0.05) ev.push(...allies.update(T, 0.05, { x: 0, z: 0 }, [{ id: 'x', x: 4, z: 0, alive: true }]));
  assert.ok(ev.some((e) => e.type === 'strike' && e.hit));
  assert.ok(ev.some((e) => e.type === 'gone' && e.ally === ally && e.why === 'time'), 'энергия кончилась — снова пал');
});

test('антимагия: снимает магию с врага и срывает его заклинание; на себе — вражеские заклинания не берут', () => {
  assert.equal(kit.cast('PURE-DISPEL-CHOSEN').dispel!.self, false);
  const ward = kit.cast('MIND-DISPEL-SELF').dispel!;
  assert.equal(ward.self, true);
  const { combat, walker } = makeCombat();
  // Снять щит и ускорение с волка.
  const wolf = combat.enemies.list.find((e) => e.id.startsWith('wolves:'))!;
  combat.enemies.addState(wolf, 'shielded', 0);
  combat.enemies.addState(wolf, 'burning', 0);
  const d = combat.enemies.dispel(wolf, ward.states, 0.1);
  assert.deepEqual(d.removed, ['shielded']);
  assert.ok(wolf.states.has('burning'), 'огонь — не магия, остаётся');
  // Маг рун колдует в героя: под антимагией — ни урона, ни состояний.
  const mage = combat.enemies.list.find((e) => e.type.spells?.length)!;
  let hero: [number, number] = [mage.x + 8, mage.z];
  for (let a = 0; a < 6.3 && !walker.canStand(...hero); a += 0.2) hero = [mage.x + Math.cos(a) * 8, mage.z + Math.sin(a) * 8];
  const run = (warded: boolean) => {
    combat.reset();
    const hits: CombatEvent[] = [];
    for (let T = 0.05; T < 12; T += 0.05) {
      if (warded) combat.hero.addState(ward.ward, T, ward.wardSeconds);
      hits.push(...combat.update(T, 0.05, hero[0], hero[1]).filter((e) => e.type === 'heroHit'));
    }
    return hits as (CombatEvent & { type: 'heroHit' })[];
  };
  const open = run(false);
  assert.ok(open.some((h) => h.amount > 0), 'без защиты маг рун ранит');
  const shielded = run(true);
  assert.ok(shielded.length > 0 && shielded.every((h) => h.amount === 0 && h.states.length === 0), 'под антимагией не берёт');
});
