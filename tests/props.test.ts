import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inZone } from '../src/world/area.ts';
import { generateTerrain, polylineDistance, slopeAt, surfaceAt, waterAt } from '../src/world/terrain.ts';
import { indexProps, maxSolidRadius, placeProps, solidAt, validateProps } from '../src/world/props.ts';
import { loadArea, loadKnownTags, loadProps, loadTerrainParams } from '../src/world/load.ts';

const area = loadArea();
const params = loadTerrainParams();
const props = loadProps();
const t = generateTerrain(area, params);
const all = placeProps(area, t, props);
const scattered = all.filter((p) => p.from === 'scatter');
const kinds = new Map(props.kinds.map((k) => [k.id, k]));
// Вид без набора моделей природы (modelSet): на нём проверяются поля model, webModel и webLods.
const plain = props.kinds.findIndex((k) => !k.modelSet);

test('объекты: data/props.json без ошибок', () => {
  assert.deepEqual(validateProps(props, area, loadKnownTags()), []);
});

test('объекты: проверка ловит ошибки в данных', () => {
  const broken = structuredClone(props);
  broken.kinds[0].tags = ['no_such_tag'];
  broken.kinds[0].parts[0].shape = 'pyramid' as never;
  broken.scatter.forest.items.ghost = 0.1;
  broken.scatter.forest.items.pine = 0.9;
  const placed = [{ kind: 'castle', pos: [5000, 10] as [number, number] }, { kind: 'hedge', along: [[10, 10] as [number, number]] }];
  const problems = validateProps(broken, { ...area, placed }, loadKnownTags());
  for (const part of ['no_such_tag', 'pyramid', 'нет вида ghost', 'сумма вероятностей', 'castle', 'вне карты', 'две точки', 'spacing']) {
    assert.ok(problems.some((p) => p.includes(part)), `нет проблемы про «${part}»:\n${problems.join('\n')}`);
  }
});

test('объекты: model — только .fbx/.obj внутри art/models', () => {
  const withModel = (model: string, modelYaw?: number) => {
    const p = structuredClone(props);
    p.kinds[plain].model = model;
    if (modelYaw !== undefined) p.kinds[plain].modelYaw = modelYaw;
    return validateProps(p, area, loadKnownTags());
  };
  assert.deepEqual(withModel('nature/pine.fbx', 90), []);
  assert.deepEqual(withModel('rock.OBJ'), []);
  assert.ok(withModel('pine.glb').some((p) => p.includes('model')));
  assert.ok(withModel('../secret/pine.fbx').some((p) => p.includes('без ..')));
  assert.ok(withModel('pine.fbx', NaN).some((p) => p.includes('modelYaw')));
});

test('объекты: webModel — только .glb внутри art/models', () => {
  const withWeb = (webModel: string) => {
    const p = structuredClone(props);
    p.kinds[plain].webModel = webModel;
    return validateProps(p, area, loadKnownTags());
  };
  assert.deepEqual(withWeb('props/barrel.glb'), []);
  assert.ok(withWeb('props/barrel.obj').some((p) => p.includes('webModel')));
  assert.ok(withWeb('../barrel.glb').some((p) => p.includes('без ..')));
});

test('объекты: modelFit и webLods — уровни подробности по возрастанию, .glb внутри art/models', () => {
  const withLods = (patch: object) => {
    const p = structuredClone(props);
    Object.assign(p.kinds[plain], { webModel: 'a/b.glb' }, patch);
    return validateProps(p, area, loadKnownTags());
  };
  assert.deepEqual(withLods({ modelFit: 'origin', webLods: [{ model: 'a/b1.glb', from: 25 }, { model: 'a/b2.glb', from: 60 }] }), []);
  assert.ok(withLods({ modelFit: 'stretch' }).some((p) => p.includes('modelFit')));
  assert.ok(withLods({ webLods: [{ model: 'a/b1.glb', from: 60 }, { model: 'a/b2.glb', from: 25 }] }).some((p) => p.includes('from')));
  assert.ok(withLods({ webLods: [{ model: 'a/b1.obj', from: 25 }] }).some((p) => p.includes('webLods 1')));
  assert.ok(withLods({ webModel: undefined, webLods: [{ model: 'a/b1.glb', from: 25 }] }).some((p) => p.includes('без webModel')));
});

test('объекты: одинаковый seed — те же объекты, другой — другие', () => {
  assert.deepEqual(placeProps(area, t, props), all);
  const other = placeProps(area, t, { ...props, seed: props.seed + 1 }).filter((p) => p.from === 'scatter');
  assert.notDeepEqual(other.slice(0, 50), scattered.slice(0, 50));
});

test('объекты: укладываемся в бюджет', () => {
  assert.ok(all.length <= props.budget, `${all.length} объектов при бюджете ${props.budget}`);
  assert.ok(scattered.length > 300, `слишком пусто: ${scattered.length}`);
});

test('объекты: россыпь не на тропах, не в воде, не у точек и не в чистых зонах', () => {
  const clear = area.zones.filter((z) => props.clear.zones.includes(z.id));
  for (const p of scattered) {
    const at = `${p.kind} [${p.x.toFixed(1)}, ${p.z.toFixed(1)}]`;
    assert.equal(waterAt(t, p.x, p.z), null, `${at} в воде`);
    assert.ok(slopeAt(t, p.x, p.z) <= props.clear.maxSlope, `${at} на круче ${props.clear.maxSlope}°`);
    for (const road of area.roads) {
      assert.ok(polylineDistance(p.x, p.z, road.points) >= road.width / 2 + props.clear.roadMargin, `${at} на тропе ${road.id}`);
    }
    for (const pt of area.points) assert.ok(Math.hypot(p.x - pt.pos[0], p.z - pt.pos[1]) >= props.clear.pointRadius, `${at} у точки ${pt.id}`);
    for (const z of clear) assert.ok(!inZone([p.x, p.z], z), `${at} в зоне ${z.id}`);
  }
});

test('объекты: лес — это лес, а на лугу деревья редкие', () => {
  const density = (surface: string) => {
    const si = area.surfaces.findIndex((s) => s.id === surface);
    const cells = t.surface.reduce((n, v) => n + (v === si ? 1 : 0), 0);
    const square = cells * t.cell * t.cell;
    const trees = scattered.filter((p) => ['pine', 'oak'].includes(p.kind) && surfaceAt(t, p.x, p.z) === si).length;
    return (trees / square) * 100; // деревьев на 100 м²
  };
  const forest = density('forest');
  const meadow = density('meadow');
  assert.ok(forest >= 1, `в лесу ${forest.toFixed(2)} деревьев на 100 м²`);
  assert.ok(meadow < forest / 5, `на лугу ${meadow.toFixed(2)}, в лесу ${forest.toFixed(2)} на 100 м²`);
});

test('объекты: тропы не перегорожены (кроме головоломок)', () => {
  const blockers = all.filter((p) => !(p.point && area.points.find((q) => q.id === p.point)?.kind === 'puzzle'));
  const index = indexProps(blockers);
  const reach = maxSolidRadius(props);
  for (const road of area.roads) {
    for (let k = 1; k < road.points.length; k++) {
      const [ax, az] = road.points[k - 1];
      const [bx, bz] = road.points[k];
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az));
      for (let s = 0; s <= steps; s++) {
        const x = ax + ((bx - ax) * s) / steps;
        const z = az + ((bz - az) * s) / steps;
        const hit = solidAt(index, kinds, x, z, props.heroRadius, reach);
        assert.equal(hit, null, `${road.id} перегорожен: ${hit?.kind} у [${x.toFixed(0)}, ${z.toFixed(0)}]`);
      }
    }
  }
});

test('объекты: у точек с model стоит свой объект, дома не в воде', () => {
  for (const pt of area.points.filter((q) => q.model)) {
    assert.ok(all.some((p) => p.point === pt.id && p.kind === pt.model), `нет объекта на точке ${pt.id}`);
  }
  for (const p of all.filter((q) => q.from === 'placed')) {
    assert.equal(waterAt(t, p.x, p.z), null, `${p.kind} [${p.x}, ${p.z}] в воде`);
  }
});

test('объекты: ряд along — изгородь сплошная, без щелей шире героя', () => {
  const hedge = kinds.get('hedge')!;
  const row = all.filter((p) => p.kind === 'hedge');
  assert.ok(row.length > 50, `в изгороди ${row.length} кустов`);
  for (let k = 1; k < row.length; k++) {
    const gap = Math.hypot(row[k].x - row[k - 1].x, row[k].z - row[k - 1].z) - 2 * hedge.radius;
    assert.ok(gap < 2 * props.heroRadius, `щель ${gap.toFixed(2)} м у [${row[k].x.toFixed(0)}, ${row[k].z.toFixed(0)}]`);
  }
});

test('объекты: solidAt находит ствол и не находит пустоту', () => {
  const tree = scattered.find((p) => p.kind === 'pine')!;
  const index = indexProps(all);
  const reach = maxSolidRadius(props);
  assert.equal(solidAt(index, kinds, tree.x, tree.z, 0.1, reach), tree);
  assert.equal(solidAt(index, kinds, 846, 504, props.heroRadius, reach), null, 'на тренировочной площадке пусто');
});
