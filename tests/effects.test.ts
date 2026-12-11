// Магия в мире (src/world/effects.ts) и настоящие решения головоломок (src/world/puzzles.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Vec2 } from '../src/world/area.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { cellsNear, makeWalker, reach, walkGrid } from '../src/world/walk.ts';
import { createWorldMagic, impactFromCast, validateEffects } from '../src/world/effects.ts';
import { checkPuzzles, withMagic } from '../src/world/puzzles.ts';
import { loadArea, loadEffects, loadKnownTags, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { cast, enchantFromCast, findReactions, loadRuneBook, parseChain, strike } from '../src/magic/index.ts';

const book = loadRuneBook();
const area = loadArea();
const params = loadTerrainParams();
const pp = loadProps();
const ep = loadEffects();
const t = generateTerrain(area, params);
const props = placeProps(area, t, pp);
const react = (a: Iterable<string>, b: Iterable<string>) => findReactions(a, b, book);
const fresh = () => createWorldMagic(area, t, props, pp, ep, react);
const spell = (chain: string) => {
  const parsed = parseChain(chain, book);
  const harm = parsed.runes.some((r) => r.category === 'action' && r.kind === 'harm');
  const s = impactFromCast(cast(parsed, book), harm);
  assert.ok(s, `${chain} — пустое заклинание`);
  return s;
};
const point = (id: string) => area.points.find((p) => p.id === id)!;
const thicket = props.find((p) => p.point === 'p3_thicket')!;
/** Клетка леса вдали от троп — для пожара. */
const forest = (): Vec2 => {
  for (let z = 60; z < 340; z += 3) {
    for (let x = 60; x < 340; x += 3) {
      if (area.surfaces[t.surface[Math.round(x / t.cell) + Math.round(z / t.cell) * t.res]].id !== 'forest') continue;
      let ok = true;
      for (let dz = -10; dz <= 10 && ok; dz += 2) for (let dx = -10; dx <= 10 && ok; dx += 2) ok = !fresh().tagsAt(x + dx, z + dz).includes('wet');
      if (ok) return [x, z];
    }
  }
  throw new Error('нет леса');
};

test('мир: data/effects.json без ошибок и ссылки на реакции, метки и виды верны', () => {
  assert.deepEqual(validateEffects(ep, book.reactions.map((r) => r.id), loadKnownTags(), pp), []);
});

test('мир: огонь в лес — пятно растёт, не дальше spread.steps, потом пепелище и лес снова как был', () => {
  const m = fresh();
  const at = forest();
  const rep = m.cast(spell('FIRE-BOLT-BURN-POINT'), at, [1, 0], 0);
  assert.ok(rep.reactions.some((r) => r.id === 'ignite'), 'возгорание с лесом');
  assert.equal(m.stateAt(at[0], at[1])?.id, 'burning');
  const first = m.active.size;
  m.tick(5);
  assert.ok(m.active.size > first, `огонь пополз: ${first} → ${m.active.size} клеток`);
  // Дальше радиуса формы + steps клеток огонь не уходит.
  const limit = (ep.shapes.projectile.radius ?? 0) + (ep.states.find((s) => s.id === 'burning')!.spread!.steps + 1) * ep.cell + 3; // +3 — ствол дерева
  let far = 0;
  for (let T = 0.25; T <= 30; T += 0.25) {
    m.tick(T);
    for (const i of m.active) {
      const x = ((i % m.n) + 0.5) * ep.cell;
      const z = (Math.floor(i / m.n) + 0.5) * ep.cell;
      far = Math.max(far, Math.hypot(x - at[0], z - at[1]));
    }
  }
  assert.ok(far <= limit + 6, `огонь ушёл на ${far.toFixed(1)} м (предел ~${limit})`);
  assert.equal(m.stateAt(at[0], at[1])?.id, 'scorched', 'после огня — пепелище');
  assert.ok(!m.tagsAt(at[0], at[1]).includes('flammable'), 'пепелище не горит снова');
  m.tick(200);
  assert.equal(m.active.size, 0, 'всё временно: лес вернулся');
  assert.equal(m.activeProps.size, 0);
});

test('мир: вода тушит огонь, жар топит лёд', () => {
  const m = fresh();
  const at = forest();
  m.cast(spell('FIRE-BOLT-BURN-POINT'), at, [1, 0], 0);
  m.cast(spell('FROST-WATER-ORB-FREEZE-POINT'), at, [1, 0], 0.5);
  assert.notEqual(m.stateAt(at[0], at[1])?.id, 'burning');
  const river = point('p1_bridge').pos;
  m.cast(spell('FROST-BOLT-FREEZE-POINT'), river, [1, 0], 1);
  assert.equal(m.stateAt(river[0], river[1])?.id, 'frozen', 'мороз по воде — лёд');
  m.cast(spell('FIRE-BOLT-BURN-POINT'), river, [1, 0], 2);
  assert.notEqual(m.stateAt(river[0], river[1])?.id, 'frozen', 'огонь растопил лёд');
});

test('мир: ледяная стена через реку держит героя, растаяла — снова не пройти', () => {
  const p1 = point('p1_bridge');
  const { from, to } = p1.passage!;
  const m = fresh();
  m.cast(spell('FROST-WATER-WALL-FREEZE-POINT'), p1.pos, [p1.pos[0] - from[0], p1.pos[1] - from[1]], 0);
  /** Пройти from → to не длиннее полутора прямых (брод в обход — длиннее). */
  const crossing = (overlay?: typeof m) => {
    const g = walkGrid(area, makeWalker(area, t, params, props, pp, overlay), 1);
    const r = reach(g, [...cellsNear(g, from, 1.5)], { goals: cellsNear(g, to, 1.5) });
    return r.reached >= 0 && r.dist[r.reached] <= Math.hypot(to[0] - from[0], to[1] - from[1]) * 1.5;
  };
  assert.equal(crossing(), false, 'без льда — только вброд в обход');
  assert.equal(crossing(m), true, 'по льду — напрямик');
  m.tick(120);
  assert.equal(crossing(m), false, 'лёд растаял');
});

test('мир: заросли — огонь сжигает, мороз + раскол раскалывает, меч прорубает; потом отрастают', () => {
  const p3 = point('p3_thicket');
  const dir: Vec2 = [1, 0];
  let m = fresh();
  m.cast(spell('FIRE-BOLT-BURN-POINT'), p3.pos, dir, 0);
  assert.equal(m.propState(thicket)?.id, 'burning');
  assert.ok(m.kindOf(thicket), 'пока горят — ещё стоят');
  m.tick(10);
  assert.equal(m.kindOf(thicket), null, 'сгорели — прохода больше ничто не держит');
  m.tick(200);
  assert.equal(m.kindOf(thicket)?.id, 'thicket', 'отросли');

  m = fresh();
  const rep = m.cast(spell('FROST-WATER-CONE-FREEZE-SHATTER-POINT'), p3.pos, dir, 0);
  assert.ok(rep.reactions.some((r) => r.id === 'shatter'), 'раскол хрупкого льда');
  assert.equal(m.kindOf(thicket), null);

  m = fresh();
  m.cast(spell('FROST-WATER-BOLT-FREEZE-POINT'), p3.pos, dir, 0);
  assert.equal(m.propState(thicket)?.id, 'frozen', 'без раскола — только заморожены');
  assert.ok(m.kindOf(thicket));

  m = fresh();
  const sword = book.weapons.find((w) => w.id === 'SWORD')!;
  const stand: Vec2 = [p3.pos[0] - 4, p3.pos[1]];
  let hits = 0;
  while (m.kindOf(thicket) && hits < 50) m.strike(stand, dir, sword.reach, sword.arc, (tags) => strike(sword, null, tags, book), ++hits);
  assert.equal(hits, Math.ceil(pp.kinds.find((k) => k.id === 'thicket')!.hp! / sword.damage), 'прочность / урон меча');
});

test('мир: сгоревшее дерево становится пнём', () => {
  const m = fresh();
  const tree = props.find((p) => p.kind === 'pine' && p.from === 'scatter')!;
  m.cast(spell('FIRE-BOLT-BURN-POINT'), [tree.x, tree.z], [1, 0], 0);
  assert.equal(m.propState(tree)?.id, 'burning');
  m.tick(20);
  assert.equal(m.kindOf(tree)?.id, 'stump');
});

test('мир: тот же каст — тот же пожар (распространение повторяемо)', () => {
  const at = forest();
  const run = () => {
    const m = fresh();
    m.cast(spell('FIRE-ORB-BURN-POINT'), at, [1, 0], 0);
    m.tick(6);
    return [...m.active].sort((a, b) => a - b).join(',');
  };
  assert.equal(run(), run());
});

// Вопрос 9 решён 10 дек 2026: проходы у всех шести головоломок, решения проверяются по-настоящему.
test('головоломки: у всех шести работают все решения из цепочек и оружия, а без решения проход закрыт', () => {
  const res = checkPuzzles(withMagic(area, 'old'), t, params, props, pp, ep, react, {
    spell,
    weapon(id, chain) {
      const w = book.weapons.find((x) => x.id === id);
      if (!w) return null;
      const enchant = chain ? enchantFromCast(cast(parseChain(chain, book), book), w, book) : null;
      return { name: w.name, swingTime: w.swingTime, reach: w.reach, arc: w.arc, hit: (tags: string[]) => strike(w, enchant, tags, book) };
    },
  });
  assert.deepEqual(res.map((r) => r.puzzle.id).sort(), ['p1_bridge', 'p2_ledge', 'p3_thicket', 'p4_ore_door', 'p5_crystal', 'p6_marsh']);
  for (const pz of res) {
    for (const s of pz.solutions) {
      if (s.how === 'walk') continue;
      assert.ok(s.opened, `${pz.puzzle.id}: «${s.solution.text}» не открыло проход — ${s.why}`);
      assert.ok(s.openFor >= 10, `${pz.puzzle.id}: «${s.solution.text}» держится только ${s.openFor} с`);
    }
    assert.ok(pz.closedLength > pz.straight * params.walkCheck.puzzleDetour, `${pz.puzzle.id}: проход открыт и без решения`);
  }
});
