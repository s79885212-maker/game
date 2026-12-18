// Стартовые слоты игры в Unity (data/magic/visual.json → slots.start, flight): каждое заклинание собирается
// без странностей и что-то делает в мире, слотов не больше клавиш, числа полёта в разумных пределах.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadMagicKit } from '../src/spell/index.ts';

const visual = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'data', 'magic', 'visual.json'), 'utf8'));
const kit = loadMagicKit();

test('игра: стартовые заклинания в слотах колдуются и не пустые', () => {
  const start: string[] = visual.slots.start;
  assert.ok(start.length > 0 && start.length <= visual.slots.keys.length, `слотов ${start.length}, клавиш ${visual.slots.keys.length}`);
  for (const chain of start) {
    const s = kit.cast(chain);
    assert.ok(!s.empty, `${chain}: ничего не делает в мире`);
    assert.equal(s.spell.run.oddities.length, 0, `${chain}: странности ${s.spell.run.oddities.map((o: { text: string }) => o.text).join('; ')}`);
  }
});

test('игра: полёт заклинания — положительные числа, конус не шире 180°', () => {
  const f = visual.flight;
  for (const k of ['range', 'speed', 'aimRadius', 'cone']) assert.ok(typeof f[k] === 'number' && f[k] > 0, `flight.${k}`);
  assert.ok(f.cone <= 180, 'flight.cone');
});
