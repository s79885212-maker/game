// Поиск дороги врагов (src/world/path.ts) и как они по ней идут (enemies.ts → goTo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineClear, searchPath } from '../src/world/path.ts';
import { generateTerrain } from '../src/world/terrain.ts';
import { placeProps } from '../src/world/props.ts';
import { greedyReach, makeWalker } from '../src/world/walk.ts';
import { createCombat, enemySpellFrom } from '../src/world/combat.ts';
import type { CombatEvent } from '../src/world/combat.ts';
import { loadArea, loadCombat, loadProps, loadTerrainParams } from '../src/world/load.ts';
import { createCaster, loadMagicKit } from '../src/spell/index.ts';

/** Стена x = 20 от z = 5 до z = 35, поле 60 × 60. */
const wall = (_fx: number, _fz: number, x: number, z: number) => x > 0 && z > 0 && x < 60 && z < 60 && !(Math.abs(x - 20) < 0.8 && z > 5 && z < 35);

test('дорога: обходит стену, каждый шаг разрешён', () => {
  const s = searchPath(wall, 10.5, 20.5, 30.5, 20.5, 80, 5000);
  s.advance(Infinity);
  assert.ok(s.path, 'дороги нет');
  assert.ok(!lineClear(wall, 10.5, 20.5, 30.5, 20.5));
  for (let i = 1; i < s.path!.length; i++) assert.ok(lineClear(wall, ...s.path![i - 1], ...s.path![i]), `шаг ${i}`);
  const end = s.path!.at(-1)!;
  assert.ok(Math.hypot(end[0] - 30.5, end[1] - 20.5) <= 1.5);
});

test('дорога: порциями — та же, что сразу; длиннее предела — нет', () => {
  const whole = searchPath(wall, 10.5, 20.5, 30.5, 20.5, 80, 5000);
  whole.advance(Infinity);
  const parts = searchPath(wall, 10.5, 20.5, 30.5, 20.5, 80, 5000);
  while (!parts.done) assert.ok(parts.advance(7) <= 7);
  assert.deepEqual(parts.path, whole.path);
  for (const [limit, cells] of [[25, 5000], [80, 50]]) {
    const s = searchPath(wall, 10.5, 20.5, 30.5, 20.5, limit, cells);
    s.advance(Infinity);
    assert.ok(s.done && !s.path, `предел ${limit} м, ${cells} клеток`);
  }
});

/** Бой в настоящей долине без магии; wolves — стая уже в погоне. */
function pack() {
  const area = loadArea();
  const params = loadTerrainParams();
  const pp = loadProps();
  const t = generateTerrain(area, params);
  const walker = makeWalker(area, t, params, placeProps(area, t, pp), pp);
  const kit = loadMagicKit();
  const den = area.points.find((q) => q.id === 'wolves')!.pos;
  const chase = (x: number, z: number, seconds: number, extra = (_x: number, _z: number) => true) => {
    const w = { ...walker, canStep: (fx: number, fz: number, tx: number, tz: number) => extra(tx, tz) && walker.canStep(fx, fz, tx, tz) };
    const combat = createCombat(area, loadCombat(), w, {
      tagsAt: () => [],
      harmAt: () => null,
      spell: (chain) => {
        const e = kit.forEnemy(chain);
        return typeof e === 'string' ? e : enemySpellFrom(e.result, e.target, e.kinds);
      },
      pool: () => createCaster(kit.pool()),
      react: kit.react,
    });
    const wolves = combat.enemies.list.filter((e) => e.id.startsWith('wolves:'));
    for (const e of wolves) e.mode = 'chase';
    const ev: CombatEvent[] = [];
    const modes = new Set<string>();
    for (let T = 0.05; T < seconds; T += 0.05) {
      ev.push(...combat.update(T, 0.05, x, z));
      for (const e of wolves) modes.add(e.mode);
    }
    return { hits: ev.filter((e) => e.type === 'attack').length, modes };
  };
  return { walker, den, chase };
}

test('погоня: волки обходят обрыв и чащу и добираются до героя', () => {
  const { walker, den, chase } = pack();
  let tried = 0;
  for (let a = 0; a < Math.PI * 2 && tried < 4; a += 0.3) {
    const x = den[0] + Math.cos(a) * 40;
    const z = den[1] + Math.sin(a) * 40;
    if (!walker.canStand(x, z) || greedyReach(walker, den[0], den[1], x, z)) continue;
    tried++;
    const r = chase(x, z, 30);
    assert.ok(r.hits > 0, `герой в (${x.toFixed(0)}, ${z.toFixed(0)}): волки не дошли, были ${[...r.modes].join(' ')}`);
  }
  assert.ok(tried > 0, 'у логова нет места за препятствием');
});

test('погоня: дороги нет — волк не упирается вечно, а бросает погоню', () => {
  const { den, chase } = pack();
  // Герой в 12 м, вокруг него — кольцо, куда не ступить.
  const [x, z] = [den[0] + 12, den[1]];
  const r = chase(x, z, 20, (px, pz) => Math.hypot(px - x, pz - z) > 5);
  assert.equal(r.hits, 0);
  assert.ok(r.modes.has('return'), [...r.modes].join(' '));
});
