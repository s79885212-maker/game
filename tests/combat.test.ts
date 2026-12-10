// Бой: запас энергии и перезарядка (src/magic/caster.ts), враги и их ИИ (src/world/enemies.ts),
// герой (src/world/hero.ts) и то, что их связывает (src/world/combat.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { makeWalker } from '../src/world/walk.ts';
import { createWorldMagic, impactFromCast } from '../src/world/effects.ts';
import { createCombat, enemySpellFrom, validateCombat, validateEnemySpells } from '../src/world/combat.ts';
import type { CombatEvent } from '../src/world/combat.ts';
import type { Enemy } from '../src/world/enemies.ts';
import { loadArea, loadCombat, loadEffects, loadKnownTags, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { cast, createCaster, findReactions, loadRuneBook, parseChain } from '../src/magic/index.ts';

const book = loadRuneBook();
const area = loadArea();
const params = loadTerrainParams();
const pp = loadProps();
const ep = loadEffects();
const data = loadCombat();
const t = generateTerrain(area, params);
const props = placeProps(area, t, pp);
const react = (a: Iterable<string>, b: Iterable<string>) => findReactions(a, b, book);

/** Цепочка → заклинание врага (так же делает песочница). */
const enemySpell = (chain: string) => {
  const parsed = parseChain(chain, book);
  const target = parsed.runes.find((r) => r.category === 'target') as { side: string; aim?: string };
  const kinds = parsed.runes.flatMap((r) => (r.category === 'action' ? [r.kind] : []));
  return enemySpellFrom(cast(parsed, book), target, kinds);
};

/** Свежий мир: магия, ходьба по ней, бой. */
function world() {
  const magic = createWorldMagic(area, t, props, pp, ep, react);
  const walker = makeWalker(area, t, params, props, pp, magic);
  const combat = createCombat(area, data, walker, {
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: enemySpell,
    pool: () => createCaster(book.rules.pool),
    react,
  });
  return { magic, walker, combat };
}

/** Прогнать бой: герой стоит в (x, z) или идёт по where(T). Возвращает все события. */
function run(c: ReturnType<typeof world>['combat'], from: number, to: number, where: (T: number) => [number, number]) {
  const events: CombatEvent[] = [];
  for (let T = from + 0.1; T <= to + 1e-9; T += 0.1) {
    const [x, z] = where(T);
    events.push(...c.update(T, 0.1, x, z));
  }
  return events;
}

const camp = (c: ReturnType<typeof world>['combat'], point: string) => c.enemies.list.filter((e) => e.id.startsWith(point + ':'));

/** Место, где можно стоять, на расстоянии r от (x, z) — для героя в тестах. */
function standAt(walker: ReturnType<typeof world>['walker'], x: number, z: number, r: number): [number, number] {
  for (let a = 0; a < Math.PI * 2; a += 0.2) {
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    if (walker.canStand(px, pz)) return [px, pz];
  }
  throw new Error(`нет места в ${r} м от (${x}, ${z})`);
}

// ---------- запас энергии и перезарядка ----------

test('маг: заклинание тратит энергию из запаса, запас растёт после паузы', () => {
  const caster = createCaster(book.rules.pool);
  const pool = book.rules.pool!;
  const r = cast('FIRE-BOLT-BURN-ENEMY', book);
  assert.equal(caster.energy(0), pool.max);
  let now = 0;
  let casts = 0;
  while (caster.check(r, now).ok) {
    caster.spend(r, now);
    casts++;
  }
  assert.ok(casts >= 2 && casts <= Math.ceil(pool.max / r.cost), `подряд ${casts} кастов по ${r.cost}`);
  const why = caster.check(r, now);
  assert.match(why.why, /Не хватает энергии/);
  assert.ok(why.wait > pool.regenDelay, 'ждать дольше задержки');
  assert.equal(caster.energy(now + pool.regenDelay * 0.9), caster.energy(now), 'в задержку запас не растёт');
  assert.ok(caster.check(r, now + why.wait + 0.01).ok, 'через названное время — можно');
});

test('маг: мощная форма перезаряжается, другие формы — нет', () => {
  const caster = createCaster(book.rules.pool);
  const ring = cast('FIRE-RING-BURN-AREA', book);
  const bolt = cast('FIRE-BOLT-BURN-ENEMY', book);
  assert.equal(ring.form, 'RING');
  assert.ok(ring.cooldown > 0);
  caster.spend(ring, 0);
  const again = caster.check(ring, 10); // энергии уже хватает
  assert.equal(caster.check(ring, ring.cooldown + 0.01).ok, true);
  assert.equal(again.ok, ring.cooldown <= 10);
  assert.equal(caster.check(ring, 1).ok, false);
  assert.match(caster.check(ring, 1).why, /перезаряжается/);
  assert.equal(caster.check(bolt, 1).ok, true, 'снаряд не ждёт кольцо');
});

test('ядро: действия накладывают состояния и толкают, пустое заклинание — ничего', () => {
  assert.deepEqual(cast('LIFE-WOOD-BOLT-BIND-ENEMY', book).applies, [{ state: 'rooted' }]);
  assert.deepEqual(cast('VOID-STONE-BOLT-PUSH-ENEMY', book).applies, [{ push: 4 }]);
  assert.deepEqual(cast('FIRE-BOLT-BURN-ENEMY', book).applies, []);
  for (const a of book.actions) {
    if (a.applies?.state) assert.ok(a.applies.state in data.states, `${a.id}: состояние ${a.applies.state} есть в combat.json → states`);
  }
});

// ---------- данные ----------

test('бой: data/combat.json без ошибок, заклинания врагов кастуются чисто', () => {
  assert.deepEqual(validateCombat(data, area, new Set(loadKnownTags())), []);
  const problems = validateEnemySpells(data, (chain) => {
    const parsed = parseChain(chain, book);
    if (!parsed.ok) return 'не разбирается';
    const r = cast(parsed, book);
    if (!r.clean) return `побочки: ${r.backfires.map((b) => b.id).join(', ')}`;
    const target = parsed.runes.find((x) => x.category === 'target') as { id: string };
    if (!['ENEMY', 'FORWARD', 'SELF'].includes(target.id)) return `цель ${target.id}: враг умеет только ENEMY, FORWARD, SELF`;
    return null;
  });
  assert.deepEqual(problems, []);
  for (const s of ep.states) if (s.harm?.adds) assert.ok(s.harm.adds in data.states, `effects ${s.id}: harm.adds есть в combat.json → states`);
});

test('бой: враги стоят там, где можно стоять; болотники — в мокром', () => {
  const { walker, combat, magic } = world();
  const total = data.camps.reduce((s, c) => s + c.units.reduce((a, u) => a + u.count, 0), 0);
  assert.equal(combat.enemies.list.length, total);
  for (const e of combat.enemies.list) {
    assert.ok(walker.canStand(e.x, e.z), `${e.id} стоит в (${e.x.toFixed(1)}, ${e.z.toFixed(1)})`);
    if (e.type.habitat) assert.ok(magic.tagsAt(e.x, e.z).some((x) => e.type.habitat!.includes(x)), `${e.id} в своей среде`);
  }
});

// ---------- ИИ ----------

test('бой: волки замечают героя, подбегают и кусают после замаха', () => {
  const { walker, combat } = world();
  const wolf = camp(combat, 'wolves')[0];
  const hero = standAt(walker, wolf.x, wolf.z, 10);
  const ev = run(combat, 0, 8, () => hero);
  assert.ok(ev.some((e) => e.type === 'notice'), 'заметили');
  const windup = ev.findIndex((e) => e.type === 'windup');
  const bite = ev.findIndex((e) => e.type === 'heroHit');
  assert.ok(windup >= 0 && bite > windup, 'сначала замах, потом укус');
  assert.ok(combat.hero.hp < data.hero.hp);
  // Вся стая бежит, а не только тот, кто заметил.
  assert.ok(camp(combat, 'wolves').every((w) => w.mode !== 'idle'));
});

test('бой: отошёл во время замаха — промах', () => {
  const { walker, combat } = world();
  const wolf = camp(combat, 'wolves')[0];
  const near = standAt(walker, wolf.x, wolf.z, 10);
  let dodge: [number, number] | null = null;
  const ev: CombatEvent[] = [];
  for (let T = 0.1; T < 8; T += 0.1) {
    const out = combat.update(T, 0.1, ...(dodge ?? near));
    ev.push(...out);
    // Увидели замах — отходим на 6 м от того, кто замахнулся.
    const w = out.find((e) => e.type === 'windup');
    if (w && !dodge) {
      const en = (w as { enemy: Enemy }).enemy;
      dodge = standAt(walker, en.x, en.z, 6);
    }
    if (dodge && out.some((e) => e.type === 'attack')) break;
  }
  const attack = ev.find((e) => e.type === 'attack') as { hit: boolean } | undefined;
  assert.ok(attack, 'удар был');
  assert.equal(attack.hit, false);
});

test('бой: далеко от дома волки бросают погоню и возвращаются здоровыми', () => {
  const { walker, combat } = world();
  const wolf = camp(combat, 'wolves')[0];
  run(combat, 0, 1, () => standAt(walker, wolf.x, wolf.z, 10));
  wolf.hp = 20;
  // Герой исчез далеко (телепорт) — стая идёт домой.
  run(combat, 1, 40, () => [64, 350]);
  for (const w of camp(combat, 'wolves')) {
    assert.equal(w.mode, 'idle', `${w.id} дома`);
    assert.equal(w.hp, w.maxHp);
  }
});

test('бой: опутанный волк стоит, оглушённый — срывает замах', () => {
  const { walker, combat } = world();
  const [wolf] = camp(combat, 'wolves');
  const hero = standAt(walker, wolf.x, wolf.z, 12);
  run(combat, 0, 0.3, () => hero);
  combat.enemies.addState(wolf, 'rooted', 0.3);
  const x = wolf.x;
  const z = wolf.z;
  run(combat, 0.3, 2, () => hero);
  assert.equal(Math.hypot(wolf.x - x, wolf.z - z), 0, 'в путах не сдвинулся');
  // Ждём замаха и оглушаем.
  let T = 2;
  for (; T < 12 && wolf.mode !== 'windup'; T += 0.1) combat.update(T, 0.1, ...hero);
  assert.equal(wolf.mode, 'windup');
  combat.enemies.addState(wolf, 'stunned', T);
  const ev = combat.update(T + 0.1, 0.1, ...hero);
  assert.ok(ev.some((e) => e.type === 'interrupt' && e.enemy === wolf));
});

test('бой: чужой маг колдует из рун — от «Вперёд» можно уйти, цепочку видно', () => {
  const { walker, combat } = world();
  const [mage] = camp(combat, 'rune_mage');
  const hero = standAt(walker, mage.x, mage.z, 15);
  const ev: CombatEvent[] = [];
  let dodged = false;
  const hitByMage = () => ev.some((e) => e.type === 'heroHit' && e.from === 'Чужой маг');
  for (let T = 0.1; T < 40 && !(dodged && hitByMage()); T += 0.1) {
    // Видим каст «Вперёд» — уходим с линии вбок на 4 м.
    const forward = mage.action?.kind === 'spell' && mage.action.spell.aim === 'forward';
    let at = hero;
    if (forward) {
      const a = mage.action as { dirX: number; dirZ: number };
      const side: [number, number] = [hero[0] - a.dirZ * 4, hero[1] + a.dirX * 4];
      if (walker.canStand(...side)) at = side;
    }
    const out = combat.update(T, 0.1, ...at);
    ev.push(...out);
    const c = out.find((e) => e.type === 'cast') as { spell: { aim: string; chain: string }; hit: boolean } | undefined;
    if (c?.spell.aim === 'forward' && at !== hero) {
      assert.equal(c.hit, false, `${c.spell.chain}: ушёл с линии — промах`);
      dodged = true;
    }
  }
  assert.ok(dodged, 'маг кастовал «Вперёд»');
  const casts = ev.filter((e) => e.type === 'cast') as { spell: { chain: string } }[];
  assert.ok(casts.length >= 2, `кастов: ${casts.length}`);
  for (const c of casts) assert.ok(data.enemies.find((k) => k.id === 'rune_mage')!.spells!.some((s) => s.chain === c.spell.chain));
  assert.ok(hitByMage(), 'автонаводку не увернуть');
});

test('бой: огонь под ногами жжёт героя, смерть — экран смерти и возрождение у последней значимой точки', () => {
  const { magic, combat } = world();
  const mentor = area.points.find((p) => p.id === 'mentor')!;
  // Подошёл к наставнику — он стал точкой возрождения.
  const ev = run(combat, 0, 0.2, () => [mentor.pos[0] + 2, mentor.pos[1]]);
  assert.ok(ev.some((e) => e.type === 'discover' && e.point.id === 'mentor'));
  // Стоит в огне. Огонь не гаснет — поджигаем каждую секунду.
  const fire = impactFromCast(cast('FIRE-RING-BURN-POINT', book), true)!;
  const spot: [number, number] = [mentor.pos[0] + 2, mentor.pos[1]];
  const hpBefore = combat.hero.hp;
  let died = -1;
  const all: CombatEvent[] = [];
  for (let T = 1; T < 120 && died < 0; T += 0.1) {
    if (Math.abs(T % 1) < 0.05) {
      const s = magic.stateAt(...spot);
      if (s?.id !== 'burning') {
        // Только на горючем месте огонь держится; на голой земле — держим состояние «горит» вручную.
        magic.cast(fire, spot, [1, 0], T);
        if (magic.stateAt(...spot)?.id !== 'burning') combat.hero.addState('burning', T);
      }
    }
    const out = combat.update(T, 0.1, ...spot);
    all.push(...out);
    if (out.some((e) => e.type === 'die')) died = T;
  }
  assert.ok(all.some((e) => e.type === 'dot'), 'урон от огня');
  assert.ok(died > 0 && hpBefore > 0, 'сгорел');
  assert.equal(combat.hero.alive, false);
  assert.ok(combat.hero.deathLeft(died) > 0, 'экран смерти');
  assert.equal(combat.respawn().id, 'mentor');
  assert.equal(combat.hero.hp, combat.hero.maxHp);
});

test('бой: лагерь оживает через respawn, только если героя рядом нет', () => {
  const { walker, combat } = world();
  const wolves = camp(combat, 'wolves');
  const c = data.camps.find((x) => x.point === 'wolves')!;
  const near = standAt(walker, wolves[0].x, wolves[0].z, 20);
  for (const w of wolves) w.hp = 0;
  run(combat, 0, 0.2, () => near);
  assert.ok(wolves.every((w) => w.mode === 'dead'));
  run(combat, 0.2, c.respawn + 1, () => near);
  assert.ok(wolves.every((w) => w.mode === 'dead'), 'герой рядом — не оживают');
  const ev = run(combat, c.respawn + 1, c.respawn + 8, () => [64, 350]);
  assert.ok(ev.some((e) => e.type === 'respawn'));
  assert.ok(wolves.every((w) => w.mode === 'idle' && w.hp === w.maxHp));
});

test('бой: болотник не выходит из мокрого, а лёд его запирает', () => {
  const { walker, combat, magic } = world();
  const [bog] = camp(combat, 'bog_things');
  const hero = standAt(walker, bog.x, bog.z, 8);
  run(combat, 0, 10, () => hero);
  assert.ok(magic.tagsAt(bog.x, bog.z).includes('wet'), 'остался в мокром');
  // Замораживаем воду вокруг — wet снимается, шагнуть некуда.
  const ice = impactFromCast(cast('FROST-WATER-RING-FREEZE-POINT', book), false)!;
  magic.cast(ice, [bog.x, bog.z], [1, 0], 10);
  const x = bog.x;
  const z = bog.z;
  const far = standAt(walker, bog.x, bog.z, 15);
  run(combat, 10, 13, () => far);
  assert.ok(Math.hypot(bog.x - x, bog.z - z) < 1.2, `вмёрз: сдвинулся на ${Math.hypot(bog.x - x, bog.z - z).toFixed(2)} м`);
});
