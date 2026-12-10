import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inBorder, pathLength, validateArea, zoneAt } from '../src/world/area.ts';
import type { Area } from '../src/world/area.ts';
import { loadArea, loadKnownTags } from '../src/world/load.ts';
import { cast, loadRuneBook } from '../src/magic/index.ts';

const area = loadArea();
const tags = loadKnownTags();
const book = loadRuneBook();
const copy = (): Area => structuredClone(area);

test('область: data/area.json без ошибок', () => {
  assert.deepEqual(validateArea(area, tags), []);
});

test('область: цепочки в решениях головоломок собираются без ошибок и побочек', () => {
  for (const p of area.points) {
    for (const s of p.solutions ?? []) {
      if (!s.chain) continue;
      const r = cast(s.chain, book);
      assert.deepEqual(r.diagnostics, [], `${p.id}: ${s.chain}`);
      assert.deepEqual(r.backfires, [], `${p.id}: ${s.chain}`);
      assert.ok(!r.empty, `${p.id}: ${s.chain} ничего не делает`);
    }
  }
});

// Вопрос 2 решён 10 дек 2026: награда в святилище — ECHO. До награды руна закрыта, поэтому ни одно решение
// головоломки на неё не опирается (иначе головоломку не решить, пока не получишь руну).
test('область: руны-награды есть в книге, и решения головоломок на них не опираются', () => {
  const rewards = area.points.filter((p) => p.reward).map((p) => p.reward!);
  assert.ok(rewards.includes('ECHO'), 'святилище даёт ECHO');
  for (const id of rewards) assert.ok(book.byId.has(id), `награда ${id}: нет такой руны в runes.json`);
  for (const p of area.points) {
    for (const s of p.solutions ?? []) {
      if (!s.chain) continue;
      const used = s.chain.split('-').map((x) => x.split(':')[0]);
      const locked = used.filter((x) => rewards.includes(x));
      assert.deepEqual(locked, [], `${p.id}: «${s.text}» опирается на руну-награду`);
    }
  }
});

test('область: верхняя зона перекрывает нижние', () => {
  assert.equal(zoneAt(area, [115, 282])?.id, 'village');
  assert.equal(zoneAt(area, [186, 212])?.id, 'pond');
  // Кристальный зал лежит внутри руин, а руины — на плато.
  assert.equal(zoneAt(area, [222, 72])?.id, 'crystal_hall');
  assert.equal(zoneAt(area, [180, 80])?.id, 'ruins');
  // Вне зон — base.
  assert.equal(zoneAt(area, [180, 340]), null);
});

test('область: полоса гор по краю', () => {
  assert.ok(inBorder(area, [10, 200]));
  assert.ok(inBorder(area, [200, 395]));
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
