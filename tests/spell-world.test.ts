// Новая магия в мире долины (этап М6): метки, след, урон от вещества, время жизни, головоломки, враги-маги.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { castSpell, createMagicWorldRules, hitTarget, impactFromSpell, lifetime, loadBlockBook, loadMagicWorldRules } from '../src/spell/index.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { createWorldMagic } from '../src/world/effects.ts';
import { checkPuzzles, withMagic } from '../src/world/puzzles.ts';
import { MIN_PUZZLE_SOLUTIONS } from '../src/world/area.ts';
import { DATA_DIR, loadArea, loadCombat, loadEffects, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { findReactions, loadRuneBook, strike } from '../src/magic/index.ts';

const book = loadBlockBook();
const w = loadMagicWorldRules(book);
const runes = loadRuneBook();
const reaction = (id: string) => runes.reactions.find((r) => r.id === id);
const impact = (chain: string) => impactFromSpell(castSpell(chain, book), book, w, reaction);
const hit = (chain: string) => hitTarget(castSpell(chain, book), book, w);

test('М6: вещество бьёт по-своему — камень сильнее воды, острое сильнее тупого; без движения — не бьёт', () => {
  const stone = hit('GUST-STONE-ORB-THROW-CHOSEN').damage;
  const water = hit('GUST-WATER-ORB-THROW-CHOSEN').damage;
  const sharp = hit('GUST-STONE-SHARP-ORB-THROW-CHOSEN').damage;
  assert.ok(stone > water && sharp > stone, `${stone} ${water} ${sharp}`);
  assert.equal(hit('GUST-STONE-WALL-FORWARD').damage, 0);
  assert.equal(hit('GUST-STONE-ORB-HOLD-CHOSEN').damage, 0, 'удерживать — не бить');
});

test('М6: состояния цели — из свойств вещества', () => {
  assert.ok(hit('FLAME-ORB-THROW-CHOSEN').applies.includes('burning'));
  assert.ok(hit('MOIST-WATER-ORB-COOL-THROW-FORWARD').applies.includes('slippery'));
  assert.ok(hit('MOIST-WATER-EARTH-ORB-THROW-CHOSEN').applies.includes('stuck'));
  assert.ok(hit('MOIST-WATER-ORB-CHARGE-THROW-CHOSEN').applies.includes('stunned'));
  assert.ok(!hit('MOIST-WATER-ORB-THROW-CHOSEN').applies.includes('stunned'), 'вода проводит, но не заряжена');
});

test('М6: метки и след — реагируют с местом по reactions.json', () => {
  const ice = impact('MOIST-WATER-WALL-COOL-FORWARD')!;
  assert.ok(ice.tags.includes('cold') && ice.geometry === 'wall');
  assert.deepEqual(ice.reactions.map((r) => r.id), ['freeze_solid']);
  assert.deepEqual(impact('GUST-STONE-WALL-FORWARD')!.reactions.map((r) => r.id), ['collapse']);
  assert.ok(impact('FLAME-ORB-THROW-CHOSEN')!.tags.includes('hot'));
  assert.equal(impact('GUST-THING-HOLD-SELF')!.geometry, 'aura');
  // Горячее + горючее — поджог: та же реакция, что у старой магии.
  assert.ok(findReactions(impact('FLAME-ORB-THROW-CHOSEN')!.tags, ['flammable'], runes).some((r) => r.id === 'ignite'));
  // Вещь мира берёт метки из сдвигов: охладить реку — холодное → лёд.
  assert.ok(impact('MOIST-THING-COOL-COOL-FORWARD')!.tags.includes('cold'));
});

test('М6: созданное живёт, пока держится энергия: больше маны и «Долго» — дольше', () => {
  const t = (ch: string) => lifetime(castSpell(ch, book), book, w);
  assert.ok(t('MOIST:30-WATER-WALL-COOL-FORWARD') > t('MOIST:10-WATER-WALL-COOL-FORWARD'));
  assert.ok(t('MOIST-WATER-WALL-COOL-LONG-FORWARD') > t('MOIST-WATER-WALL-COOL-FORWARD'));
  assert.ok(t('MOIST-WATER-WALL-COOL-LONG:-1-FORWARD') < t('MOIST-WATER-WALL-COOL-FORWARD'));
});

test('М6: не хватило маны — в мир ничего не приходит', () => {
  const c = castSpell('FLAME:40-ORB-THROW-CHOSEN', book, { available: 5 });
  assert.equal(impactFromSpell(c, book, w, reaction), null);
});

test('М6: world.json проверяется', () => {
  const raw = JSON.parse(readFileSync(join(DATA_DIR, 'magic', 'world.json'), 'utf8'));
  raw.places.list.push({ material: 'нет', reaction: 'нет' });
  raw.applies.list.push({ state: 'нет' });
  assert.throws(
    () => createMagicWorldRules(raw, book, { tags: [], reactions: [], combatStates: [] }),
    /вещества «нет»[\s\S]*реакции «нет»[\s\S]*состояния «нет»/,
  );
});

const area = loadArea();
const params = loadTerrainParams();
const pp = loadProps();
const ep = loadEffects();
const terrain = generateTerrain(area, params);
const props = placeProps(area, terrain, pp);
const react = (a: Iterable<string>, b: Iterable<string>) => findReactions(a, b, runes);

test('М6: ледяная стена на сухом лугу — лёд, и тает, когда кончается энергия', () => {
  const m = createWorldMagic(area, terrain, props, pp, ep, react);
  // Сухая земля у деревни.
  const at = area.points.find((p) => p.id === 'training')!.pos;
  const ice = impact('MOIST-WATER-WALL-COOL-FORWARD')!;
  m.cast(ice, at, [1, 0], 0);
  assert.equal(m.stateAt(at[0], at[1])?.id, 'frozen', 'вещество ставит лёд и там, где реакции с местом нет');
  m.tick(ice.lasts - 1);
  assert.equal(m.stateAt(at[0], at[1])?.id, 'frozen');
  m.tick(ice.lasts + 1);
  assert.equal(m.stateAt(at[0], at[1]), null, 'энергия кончилась — растаяло');
});

test('М6: головоломки решаются новой магией — у каждой 3+ решения, все сработали', () => {
  const res = checkPuzzles(withMagic(area, 'new'), terrain, params, props, pp, ep, react, {
    spell: (chain) => impact(chain) ?? `${chain}: пусто`,
    weapon(id) {
      const wp = runes.weapons.find((x) => x.id === id);
      return wp ? { name: wp.name, swingTime: wp.swingTime, reach: wp.reach, arc: wp.arc, hit: (tags: string[]) => strike(wp, null, tags, runes) } : null;
    },
  });
  assert.equal(res.length, 6);
  for (const pz of res) {
    assert.ok(pz.solutions.length >= MIN_PUZZLE_SOLUTIONS, `${pz.puzzle.id}: решений ${pz.solutions.length}`);
    for (const s of pz.solutions) {
      if (s.how === 'walk') continue;
      assert.ok(s.opened, `${pz.puzzle.id}: «${s.solution.text}» — ${s.why}`);
      assert.ok(s.openFor >= 10, `${pz.puzzle.id}: «${s.solution.text}» держится ${s.openFor} с`);
    }
  }
});

test('М6: цепочки новой магии в area.json и у врагов-магов собираются без странностей и что-то делают', () => {
  const chains: string[] = [];
  for (const p of area.points) for (const s of p.solutions ?? []) if (s.spell) chains.push(s.spell);
  for (const k of loadCombat().enemies) for (const s of k.spells ?? []) {
    assert.ok(s.spell, `${k.id}: у «${s.chain}» нет цепочки новой магии`);
    chains.push(s.spell!);
  }
  for (const ch of chains) {
    const c = castSpell(ch, book);
    assert.deepEqual(c.run.oddities.map((o) => o.code), [], ch);
    assert.ok(impactFromSpell(c, book, w, reaction), `${ch}: ничего не делает в мире`);
  }
});

// --- М7: перевод для сцены песочницы и браузерные модули ---
import { checkVisual, sceneCondition, sceneKinds, toSceneCast } from '../src/spell/index.ts';
import { browserModules, compileModule } from '../tools/web.ts';

const visual = JSON.parse(readFileSync(join(DATA_DIR, 'magic', 'visual.json'), 'utf8'));
const scene = (chain: string, opts = {}) => toSceneCast(castSpell(chain, book, opts), book, w, visual, reaction);

test('М7: visual.json согласован с блоками и сбоями', () => {
  assert.deepEqual(checkVisual(visual, book), []);
  assert.ok(checkVisual({ ...visual, failure: {} }, book).length >= book.stability.failures.length);
});

test('М7: сцена получает цвет вещества, фигуру следа, наводку, урон и состояния', () => {
  const ice = scene('MOIST-WATER-ORB-COOL-THROW-CHOSEN');
  assert.equal(ice.visual!.color, visual.materialColor.ice);
  assert.equal(ice.visual!.geometry, 'projectile');
  assert.deepEqual(ice.aim, { targetSide: 'enemy', aim: 'enemy' });
  assert.ok(ice.visual!.motion.includes('crystallize'));
  assert.equal(scene('GUST-STONE-WALL-FORWARD').visual!.geometry, 'wall');
  assert.equal(scene('GUST-STONE-WALL-FORWARD').aim.aim, 'forward');
  assert.equal(scene('GUST-THING-MEND-SELF').aim.targetSide, 'self');
  assert.deepEqual(sceneKinds(scene('GUST-THING-MEND-SELF')), ['support']);
  assert.ok(sceneKinds(scene('GUST-STONE-ORB-THROW-CHOSEN')).includes('harm'));
  assert.ok(scene('GUST-STONE-WALL-HOLD-WIDE:2-FORWARD').visual!.scale > scene('GUST-STONE-WALL-HOLD-FORWARD').visual!.scale, 'Ширина — к явлению');
  assert.ok(scene('FLAME-ORB-THROW-CHOSEN').applies.some((a) => a.state === 'burning'));
  // Не хватило маны — сцена показывает рассыпавшиеся руны.
  assert.equal(scene('FLAME:40-ORB-THROW-CHOSEN', { available: 1 }).visual, null);
});

test('М7: нестабильность видна, сбой — своей анимацией', () => {
  const calm = scene('GUST-STONE-ORB-THROW-CHOSEN', { mastery: 1, control: 1 });
  const wild = scene('FLAME:60-STONE-WATER-WALL-HEAT-POWER:3-COMPRESS-POWER:3-THROW-CHOSEN-DELAY');
  assert.equal(calm.visual!.unstable, 0);
  assert.ok(wild.visual!.unstable > 0, `стабильность ${wild.spell.stability}`);
  let failed = null;
  for (let seed = 0; seed < 200 && !failed; seed++) {
    const s = scene('FLAME:60-STONE-ORB-HEAT-POWER:3-THROW-CHOSEN', { seed });
    if (s.backfires.length) failed = s;
  }
  assert.ok(failed && Object.values(visual.failure).includes(failed.backfires[0].id));
});

test('М7: условие-ставка по меткам цели в сцене', () => {
  const s = scene('MOIST-WATER-ORB-THROW-CHOSEN-IF_WET');
  const wet = sceneCondition(s, w, { tags: ['wet'] });
  const dry = sceneCondition(s, w, { tags: ['dry'] });
  assert.ok(wet.met && !dry.met && wet.mul > 1 && dry.mul > 0 && dry.mul < 1);
  assert.ok(sceneCondition(scene('FLAME-ORB-THROW-CHOSEN-DELAY'), w, { tags: [] }).delay > 0);
});

test('М7: новое ядро отдаётся в браузер без Node API', () => {
  const mods = browserModules('spell');
  assert.ok(mods.includes('browser.ts') && mods.includes('scene.ts') && !mods.includes('load.ts'));
  for (const m of mods) {
    const js = compileModule('spell', m.replace('.ts', '.js'))!;
    assert.ok(!/from ['"]node:/.test(js), `${m}: Node API в браузере`);
    assert.ok(!/from ['"][^'"]+\.ts['"]/.test(js), `${m}: импорт .ts`);
  }
});
