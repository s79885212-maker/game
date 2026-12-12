// Свобода магии (vision §3, §16): энергия — выбор «чистая / природная» × аспект; способности из вымысла
// (data/magic/fiction.json) собираются из блоков.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createBlockBook, loadMagicKit, sceneKinds } from '../src/spell/index.ts';

const kit = loadMagicKit();
const book = kit.book;
const DATA = join(import.meta.dirname, '..', 'data', 'magic');
const read = (f: string) => JSON.parse(readFileSync(join(DATA, f), 'utf8'));
const fiction = read('fiction.json');

test('энергия: чистая — любого аспекта и без типа, природная — только то, что есть в природе', () => {
  const energies = book.blocks.filter((b) => b.stage === 'energy');
  const pure = new Set(energies.filter((b) => b.source === 'pure').map((b) => b.aspect));
  const natural = energies.filter((b) => b.source === 'natural');
  for (const a of Object.keys(book.world.aspects)) assert.ok(pure.has(a), `нет чистой энергии аспекта ${a}`);
  assert.ok(pure.has('none'), 'нужна чистая энергия без типа');
  for (const b of natural) assert.equal(book.world.aspects[b.aspect].natural, true, `${b.id}: природная, но аспекта нет в природе`);
  for (const [a, x] of Object.entries(book.world.aspects)) if (x.natural) assert.ok(natural.some((b) => b.aspect === a), `нет природной энергии аспекта ${a}`);
  // Природная энергия пространства — ошибка данных.
  const raw = { blocks: read('blocks.json'), rules: read('rules.json'), materials: read('materials.json'), stability: read('stability.json') };
  raw.blocks.blocks.push({ id: 'NAT_SPACE', name: 'x', stage: 'energy', source: 'natural', aspect: 'space', cost: 1, text: 'x' });
  assert.throws(() => createBlockBook(raw), /нет в природе/);
});

test('энергия: чистая всегда немного сильнее, природная дешевле — vision §3', () => {
  const pure = kit.cast('WIND-STONE-ORB-THROW-CHOSEN').spell;
  const nat = kit.cast('GUST-STONE-ORB-THROW-CHOSEN').spell;
  assert.ok(pure.power > nat.power, `${pure.power} > ${nat.power}`);
  assert.ok(pure.cost > nat.cost);
});

test('склонность аспекта: с Пространством перенос сильнее, чем с чистой маной', () => {
  const space = kit.cast('SPACE-TELEPORT-FORWARD').spell.phenomena[0].power;
  const raw = kit.cast('PURE-TELEPORT-FORWARD').spell.phenomena[0].power;
  assert.ok(space > raw, `${space} > ${raw}`);
});

test('способности из вымысла собираются: без странностей, делают то, что должны', () => {
  assert.ok(fiction.abilities.length >= 20);
  for (const a of fiction.abilities) {
    const sc = kit.cast(a.chain);
    const where = `${a.name} (${a.chain})`;
    assert.deepEqual(sc.spell.run.oddities.map((o) => o.text), [], where);
    assert.equal(sc.empty, false, `${where}: ничего не делает в мире`);
    const e = a.expect;
    if (e.harm) assert.ok(sc.powerPerTarget > 0 && sceneKinds(sc).includes('harm'), `${where}: должно бить`);
    if (e.support) assert.ok(sceneKinds(sc).includes('support'), `${where}: должно быть поддержкой`);
    if (e.teleport) assert.equal(sc.teleport, true, `${where}: должно переносить мага`);
    if (e.summon) assert.ok(sc.summon, `${where}: должно призывать существо`);
    if (e.charm) assert.ok(sc.charm, `${where}: должно подчинять`);
    if (e.timeStop) assert.ok(sc.timeStop, `${where}: должно останавливать время`);
    if (e.raise) assert.ok(sc.raise, `${where}: должно поднимать павшего`);
    if (e.enchant) assert.ok(sc.enchant, `${where}: должно ложиться на оружие`);
    if (e.dispel) assert.ok(sc.dispel, `${where}: должно развеивать магию`);
    if (e.geometry) assert.equal(sc.impact?.geometry, e.geometry, where);
    for (const s of e.applies ?? []) assert.ok(sc.applies.some((x) => x.state === s), `${where}: нет состояния ${s}`);
  }
});

test('каталог: пробелы записаны и не пересекаются со способностями', () => {
  for (const g of fiction.gaps) assert.ok(g.needs, g.id);
  const ids = new Set(fiction.abilities.map((a: { id: string }) => a.id));
  for (const g of fiction.gaps) assert.ok(!ids.has(g.id), `${g.id}: и собирается, и в пробелах`);
});
