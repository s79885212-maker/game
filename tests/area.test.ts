import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inBorder, pathLength, validateArea, zoneAt } from '../src/world/area.ts';
import type { Area } from '../src/world/area.ts';
import { loadArea, loadKnownTags } from '../src/world/load.ts';
import { castSpell, loadBlockBook, loadMagicKit } from '../src/spell/index.ts';

const area = loadArea();
const tags = loadKnownTags();
const book = loadBlockBook();
const kit = loadMagicKit();
const copy = (): Area => structuredClone(area);

test('область: data/area.json без ошибок', () => {
  assert.deepEqual(validateArea(area, tags), []);
});

test('область: заклинания в решениях головоломок собираются без странностей и что-то делают в мире', () => {
  for (const p of area.points) {
    for (const s of p.solutions ?? []) {
      if (!s.chain) continue;
      const c = castSpell(s.chain, book);
      assert.deepEqual(c.run.oddities.map((o) => o.code), [], `${p.id}: ${s.chain}`);
      assert.ok(typeof kit.impact(s.chain) !== 'string', `${p.id}: ${s.chain} ничего не делает в мире`);
    }
  }
});

// Вопрос 2 (награда в святилище) после М9: святилище даёт блоки и свиток (data/magic/learning.json → find),
// а что к шагу квеста головоломку есть чем решить — tests/spell-learning.test.ts.

test('область: верхняя зона перекрывает нижние', () => {
  assert.equal(zoneAt(area, [815, 482])?.id, 'village');
  assert.equal(zoneAt(area, [886, 412])?.id, 'pond');
  // Кристальный зал лежит внутри руин, а руины — на плато.
  assert.equal(zoneAt(area, [922, 272])?.id, 'crystal_hall');
  assert.equal(zoneAt(area, [880, 280])?.id, 'ruins');
  // Вне зон — base (луг у Северного тракта).
  assert.equal(zoneAt(area, [760, 700]), null);
});

test('область: полоса гор по краю', () => {
  assert.ok(inBorder(area, [10, 200]));
  assert.ok(inBorder(area, [1000, 2010]));
  assert.ok(!inBorder(area, [200, 200]));
});

test('область: проверка ловит ошибки геймдизайнера', () => {
  const a = copy();
  a.surfaces[0].tags.push('sticky');
  a.points.find((p) => p.kind === 'puzzle')!.solutions!.splice(1);
  a.points.push({ id: 'lost', kind: 'npc', name: 'Потерянный', pos: [5, 5] });
  a.zones.push({ id: 'bad', name: 'Плохая', surface: 'lava', relief: 'flat', height: [1, 1], circle: { center: [100, 100], radius: 5 } });
  a.quests[0].steps.push('nowhere');
  const problems = validateArea(a, tags).join('\n');
  assert.match(problems, /метки «sticky» нет/);
  assert.match(problems, /меньше 3 решений/);
  assert.match(problems, /«lost»: стоит в горах/);
  assert.match(problems, /нет поверхности «lava»/);
  assert.match(problems, /нет точки «nowhere»/);
});

test('область: маршрут квеста 1 проходится пешком быстрее 2 минут', () => {
  // Скорость шага в песочнице — 5 м/с (web/scene.js, WALK_SPEED).
  const pos = new Map(area.points.map((p) => [p.id, p.pos]));
  const q1 = area.quests.find((q) => q.id === 'q1')!;
  const seconds = pathLength(q1.steps.map((s) => pos.get(s)!)) / 5;
  assert.ok(seconds < 120, `${Math.round(seconds)} с`);
});
