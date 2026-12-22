// Природа: модели из data/models.json → nature, варианты и уровни у видов props.json, тропинки (data/paths.json)
// и мелочь под ногами (data/clutter.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildNature } from '../tools/models/build.ts';
import { toObj } from '../tools/models/export.ts';
import { bounds, triangleCount } from '../tools/models/mesh.ts';
import { generateTerrain, heightAt } from '../src/world/terrain.ts';
import { kindHeight, kindModelVariants, propVariant, validateProps } from '../src/world/props.ts';
import { naturalPaths, pathGround, pathRibbon, ribbonIndex, validatePaths } from '../src/world/paths.ts';
import { clutterAround, clutterModel, validateClutter } from '../src/world/clutter.ts';
import { loadArea, loadClutter, loadKnownTags, loadPaths, loadProps, loadTerrainParams } from '../src/world/load.ts';

const ROOT = join(import.meta.dirname, '..');
const recipes = JSON.parse(readFileSync(join(ROOT, 'data', 'models.json'), 'utf8')).nature;
const built = buildNature(recipes);
const byFile = new Map(built.map((b) => [b.file, b]));
const props = loadProps();
const area = loadArea();
const pathParams = loadPaths();
const clutter = loadClutter();

test('природа: модели в бюджете, с землёй в нуле, цвета из палитры рецепта, OBJ собирается', () => {
  assert.ok(built.length > 30, `моделей природы ${built.length}`);
  for (const { id, budget, model } of built) {
    const tris = triangleCount(model);
    assert.ok(tris > 0 && tris <= budget, `${id}: ${tris} треугольников, бюджет ${budget}`);
    const [lo, hi] = bounds(model);
    assert.ok(lo[1] > -0.5 && lo[1] <= 0.05, `${id}: низ на y = ${lo[1].toFixed(3)} (комель и камни чуть в земле — на склоне не висят)`);
    assert.ok(hi[1] > 0.05, `${id}: плоская`);
    for (const p of model.pieces) assert.ok(/^#[0-9a-f]{6}$/i.test(p.paint.color), `${id}: цвет ${p.paint.color}`);
    const { obj } = toObj(model, `${id}.mtl`);
    assert.equal(obj.split('\n').filter((l) => l.startsWith('f ')).length, tris, `${id}: граней в OBJ`);
    // Номера в гранях не выходят за число v / vt / vn (у коры нет UV — счётчик vt свой, иначе Unity падает при импорте).
    const count = { v: 0, vt: 0, vn: 0 };
    for (const line of obj.split('\n')) {
      const t = line.split(' ');
      if (t[0] === 'v' || t[0] === 'vt' || t[0] === 'vn') count[t[0]]++;
      else if (t[0] === 'f')
        for (const corner of t.slice(1)) {
          const [v, vt, vn] = corner.split('/').map((x) => (x ? Number(x) : 0));
          assert.ok(v <= count.v && vt <= count.vt && vn <= count.vn, `${id}: грань ссылается дальше записанного: ${line}`);
        }
    }
  }
});

test('природа: дальний уровень проще ближнего, варианты различаются', () => {
  for (const [id, r] of Object.entries<any>(recipes)) {
    const lod0 = built.filter((b) => b.kind === id && b.level === 0);
    assert.equal(lod0.length, r.variants.length, `${id}: вариантов`);
    const far = built.find((b) => b.kind === id && b.file.endsWith('_far'));
    if (r.levels >= 2) {
      assert.ok(far, `${id}: нет дальнего уровня`);
      for (const b of lod0) assert.ok(triangleCount(far!.model) < triangleCount(b.model), `${b.id}: дальний не проще ближнего`);
    }
    const sizes = new Set(lod0.map((b) => bounds(b.model)[1].map((x) => x.toFixed(2)).join()));
    if (lod0.length > 1) assert.ok(sizes.size > 1, `${id}: варианты одинаковые`);
  }
});

test('природа: у видов props.json с modelSet все файлы уровней строятся, высота близка к фигурам, файлы на месте', () => {
  let sets = 0;
  for (const kind of props.kinds) {
    if (!kind.modelSet || kind.modelFar === 'own') continue; // дома Рунгарда — tests/buildings.test.ts
    sets++;
    const variants = kindModelVariants(kind);
    assert.equal(variants.length, kind.modelVariants ?? 1, `${kind.id}: вариантов`);
    for (const levels of variants) {
      for (let i = 1; i < levels.length; i++) assert.ok(levels[i].from > levels[i - 1].from, `${kind.id}: дальности уровней не растут`);
      for (const l of levels) {
        const b = byFile.get(l.file);
        assert.ok(b, `${kind.id}: модели ${l.file} нет в data/models.json → nature`);
        if (l.from > 0) continue;
        // Модель ставится как сделана (origin): коллайдер и дальность — по высоте фигур, она не должна врать сильно.
        const h = bounds(b!.model)[1][1];
        const want = kindHeight(kind);
        assert.ok(h > want * 0.55 && h < want * 1.8, `${kind.id}: модель ${l.file} высотой ${h.toFixed(2)}, фигуры ${want}`);
        // Сами файлы делает npm run models (в git — через LFS); без них песочница и Unity ставят фигуры.
        if (!existsSync(join(ROOT, 'art', 'models', `${l.file}.glb`))) console.log(`  (нет art/models/${l.file}.glb — npm run models)`);
      }
    }
  }
  assert.ok(sets >= 10, `видов с моделями природы ${sets}`);
});

test('природа: вариант объекта — по месту, ровно и в пределах', () => {
  const counts = [0, 0, 0];
  for (let i = 0; i < 3000; i++) {
    const p = { x: (i * 7.31) % 2048, z: (i * 13.17) % 2048 };
    const v = propVariant(p, 3);
    assert.ok(v >= 0 && v < 3);
    assert.equal(propVariant({ ...p }, 3), v, 'тот же объект — тот же вариант');
    counts[v]++;
  }
  for (const c of counts) assert.ok(c > 800, `варианты неровно: ${counts}`);
  assert.equal(propVariant({ x: 5, z: 5 }, 1), 0);
});

test('природа: проверка props.json ловит ошибки в наборах моделей', () => {
  assert.deepEqual(validateProps(props, area, loadKnownTags()), []);
  const broken = structuredClone(props);
  const pine = broken.kinds.find((k) => k.id === 'pine')!;
  pine.modelVariants = 0;
  pine.modelLods = [110, 40];
  const problems = validateProps(broken, area, loadKnownTags());
  assert.ok(problems.some((p) => p.includes('pine')), `нет проблемы про pine:\n${problems.join('\n')}`);
});

const t = generateTerrain(area, loadTerrainParams());

test('тропинки: данные без ошибок, тропы идут по земле с мягкими краями', () => {
  assert.deepEqual(validatePaths(pathParams, area), []);
  const trails = naturalPaths(area, pathParams, 11);
  assert.ok(trails.length > 10, `троп ${trails.length}`);
  for (const tr of trails) {
    assert.ok(tr.samples.length >= 2, `${tr.road}: мало точек`);
    for (const s of tr.samples) {
      assert.ok(s.left > 0 && s.right > 0 && s.left <= tr.width && s.right <= tr.width, `${tr.road}: ширина ${s.left}/${s.right}`);
      assert.ok(Math.abs(Math.hypot(s.dx, s.dz) - 1) < 1e-6, `${tr.road}: направление не единичное`);
    }
  }
  assert.ok(trails.some((tr) => tr.ruts), 'у широких дорог нет колей');
  const ground = pathGround(area, t, pathParams);
  assert.equal(ground.surface.length, t.surface.length);
  assert.ok(ground.onPath.some((v) => v === 1), 'ни один узел не на тропе');
  // Под тропой земля перекрашена в соседнюю поверхность, сама сетка поверхностей (магия, шаги) не тронута.
  const earth = area.surfaces.findIndex((s) => s.id === 'earth');
  let recolored = 0;
  for (let i = 0; i < t.surface.length; i++) if (t.surface[i] === earth && ground.surface[i] !== earth) recolored++;
  assert.ok(recolored > 1000, `перекрашено узлов ${recolored}`);
});

test('тропинки: лента — край прозрачный, середина плотная, лицом вверх, над землёй', () => {
  const trails = naturalPaths(area, pathParams, 11);
  const h = (x: number, z: number) => heightAt(t, x, z);
  const wet = (x: number, z: number) => !Number.isNaN(t.water[Math.round(x / t.cell) + Math.round(z / t.cell) * t.res]);
  for (const k of [0, trails.findIndex((tr) => tr.ruts)]) {
    const r = pathRibbon(trails[k], k, pathParams, 11, h, wet);
    assert.equal(r.across, trails[k].ruts ? 13 : 9);
    assert.equal(r.pos.length, r.rows * r.across * 3);
    assert.equal(r.rgba.length, r.rows * r.across * 4);
    const mid = (r.across - 1) / 2;
    for (let i = 0; i < r.rows; i++) {
      const row = i * r.across;
      assert.equal(r.rgba[row * 4 + 3], 0, 'левый край не прозрачный');
      assert.equal(r.rgba[(row + r.across - 1) * 4 + 3], 0, 'правый край не прозрачный');
      const x = r.pos[(row + mid) * 3], y = r.pos[(row + mid) * 3 + 1], z = r.pos[(row + mid) * 3 + 2];
      if (!wet(x, z)) assert.equal(r.rgba[(row + mid) * 4 + 3], 1, 'середина не плотная');
      assert.ok(Math.abs(y - h(x, z) - pathParams.lift) < 1e-3, 'лента не на земле');
    }
    // Лицевая сторона вверх: против часовой сверху, нормаль (b − a) × (d − a) смотрит в +y.
    const idx = ribbonIndex(r, 0, Math.min(r.rows - 1, 20));
    assert.equal(idx.length, Math.min(r.rows - 1, 20) * (r.across - 1) * 6);
    for (let n = 0; n < idx.length; n += 3) {
      const p = (j: number) => [r.pos[idx[n + j] * 3], r.pos[idx[n + j] * 3 + 1], r.pos[idx[n + j] * 3 + 2]];
      const [a, b, d] = [p(0), p(1), p(2)];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const ny = u[2] * v[0] - u[0] * v[2];
      const area2 = Math.hypot(u[1] * v[2] - u[2] * v[1], ny, u[0] * v[1] - u[1] * v[0]);
      if (area2 > 1e-6) assert.ok(ny > 0, `треугольник ${n / 3} смотрит вниз`);
    }
  }
  // По всей карте: складок на поворотах почти нет (единицы на самых крутых изгибах серпантина).
  let down = 0, total = 0;
  trails.forEach((tr, k) => {
    const r = pathRibbon(tr, k, pathParams, 11, h, () => false);
    const idx = ribbonIndex(r, 0, r.rows - 1);
    for (let n = 0; n < idx.length; n += 3) {
      const a = idx[n] * 3, b = idx[n + 1] * 3, d = idx[n + 2] * 3;
      const ux = r.pos[b] - r.pos[a], uz = r.pos[b + 2] - r.pos[a + 2], vx = r.pos[d] - r.pos[a], vz = r.pos[d + 2] - r.pos[a + 2];
      const ny = uz * vx - ux * vz;
      total++;
      if (ny < -1e-6) down++;
    }
  });
  assert.ok(down <= total * 1e-4, `складок ${down} из ${total}`);
});

test('мелочь: данные без ошибок, расстановка повторяется, не в воде и не на тропе', () => {
  assert.deepEqual(validateClutter(clutter, area), []);
  const [cx, cz] = area.start ?? [1024, 1024];
  const ground = pathGround(area, t, pathParams);
  const skip = (node: number) => ground.onPath[node] === 1;
  const a = clutterAround(area, t, clutter, cx, cz, clutter.radius, skip);
  const b = clutterAround(area, t, clutter, cx, cz, clutter.radius, skip);
  assert.deepEqual(a, b, 'на том же месте — та же мелочь');
  assert.ok(a.length > 200, `мелочи вокруг старта ${a.length}`);
  for (const it of a) {
    assert.ok((it.x - cx) ** 2 + (it.z - cz) ** 2 <= clutter.radius ** 2 + 1e-6, 'за радиусом');
    const node = Math.round(it.x / t.cell) + Math.round(it.z / t.cell) * t.res;
    assert.ok(Number.isNaN(t.water[node]), 'в воде');
    assert.notEqual(ground.onPath[node], 1, 'на тропе');
    const kind = clutter.kinds[it.kind];
    assert.ok(kind.variants.includes(it.variant), `${it.kind}: вариант ${it.variant}`);
    assert.ok(byFile.has(clutterModel(kind, it.variant)), `${it.kind}: нет модели ${clutterModel(kind, it.variant)}`);
  }
  // Сдвиг камеры не переставляет то, что осталось в круге.
  const moved = clutterAround(area, t, clutter, cx + 6, cz, clutter.radius, skip);
  const key = (it: { x: number; z: number; kind: string }) => `${it.kind}@${it.x.toFixed(3)},${it.z.toFixed(3)}`;
  const inBoth = new Set(moved.map(key));
  const kept = a.filter((it) => (it.x - cx - 6) ** 2 + (it.z - cz) ** 2 <= clutter.radius ** 2);
  for (const it of kept) assert.ok(inBoth.has(key(it)), 'мелочь переставилась при шаге камеры');
});

test('мелочь: проверка ловит ошибки', () => {
  const broken = structuredClone(clutter);
  broken.radius = -1;
  broken.surfaces.meadow = { ghost: 0.5 };
  const problems = validateClutter(broken, area);
  assert.ok(problems.length >= 2, problems.join('\n'));
});

test('листва (стиль Genshin): атлас с вырезом, UV в своих участках, светотень в цвете вершин', async () => {
  const { foliageAtlas, atlasRgba, REGIONS, SOLID_UV, ATLAS_SIZE } = await import('../tools/models/textures.ts');
  const atlas = foliageAtlas();
  const rgba = atlasRgba(atlas);
  assert.equal(rgba.length, ATLAS_SIZE * ATLAS_SIZE * 4);
  // Белая сплошная полоса — множитель 1 для коры и сердцевины крон.
  const sx = Math.round(SOLID_UV[0] * ATLAS_SIZE), sy = Math.round(SOLID_UV[1] * ATLAS_SIZE);
  const k = (sx + sy * ATLAS_SIZE) * 4;
  assert.deepEqual([...rgba.slice(k, k + 4)], [255, 255, 255, 255]);
  // В каждом участке есть и листья (непрозрачное), и просветы (прозрачное) — вырез работает.
  for (const [name, r] of Object.entries(REGIONS)) {
    let solid = 0, clear = 0;
    for (let y = Math.ceil(r.v0 * ATLAS_SIZE); y < r.v1 * ATLAS_SIZE; y += 3)
      for (let x = Math.ceil(r.u0 * ATLAS_SIZE); x < r.u1 * ATLAS_SIZE; x += 3) (atlas.alpha[x + y * ATLAS_SIZE] >= 0.5 ? solid++ : clear++);
    assert.ok(solid > 0.08 * (solid + clear) && clear > 0.08 * (solid + clear), `${name}: листья ${solid}, просветы ${clear}`);
  }
  let leafy = 0;
  for (const { id, model } of built) {
    for (const p of model.pieces) {
      const n = p.p.length / 3;
      if (p.c) {
        assert.equal(p.c.length, n * 3, `${id}: цвет вершин на каждую вершину`);
        assert.ok(p.c.every((v) => v >= 0 && v <= 1.6), `${id}: множитель цвета в разумных пределах`);
      }
      if (p.paint.texture) {
        leafy++;
        assert.ok(p.uv && p.uv.length === n * 2, `${id}: у листвы UV на каждую вершину`);
        assert.ok(p.paint.cutout, `${id}: листва — с вырезом по альфе`);
        assert.ok(p.uv.every((v) => v >= 0 && v <= 1), `${id}: UV внутри атласа`);
      }
    }
  }
  assert.ok(leafy > 50, `деталей листвы ${leafy}`);
  // Кроны — карточки, а не шары: у ближнего дуба листвы большая часть треугольников.
  const oak = built.find((b) => b.id === 'oak_a_lod0')!;
  const leafTris = oak.model.pieces.filter((p) => p.paint.texture).reduce((s, p) => s + p.i.length / 3, 0);
  assert.ok(leafTris > triangleCount(oak.model) * 0.5, `дуб: листвы ${leafTris} из ${triangleCount(oak.model)}`);
});

test('листва: GLB ссылается на атлас, у всех материалов модели с листвой он есть, кора смотрит в белую полосу', async () => {
  const { toGlb } = await import('../tools/models/export.ts');
  const glb = toGlb(built.find((b) => b.id === 'oak_a_lod0')!.model);
  const len = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + len).toString('utf8'));
  assert.deepEqual(json.images, [{ uri: 'textures/foliage.png' }]);
  assert.ok(json.materials.every((m: { pbrMetallicRoughness: { baseColorTexture?: unknown } }) => m.pbrMetallicRoughness.baseColorTexture), 'атлас у всех материалов');
  const leaf = json.materials.filter((m: { alphaMode?: string }) => m.alphaMode === 'MASK');
  assert.ok(leaf.length > 0 && leaf.every((m: { extras?: { foliage?: boolean } }) => m.extras?.foliage), 'листва: вырез и метка ветра');
  assert.ok(json.meshes[0].primitives.every((p: { attributes: Record<string, number> }) => p.attributes.TEXCOORD_0 !== undefined && p.attributes.COLOR_0 !== undefined));
});

test('ковёр травы: данные без ошибок, густо на лугу, подкраска под землю в пределах', async () => {
  const { groundTint } = await import('../src/world/clutter.ts');
  assert.ok(clutter.field, 'clutter.json → field');
  assert.deepEqual(validateClutter(clutter, area), []);
  const field = clutter.field!;
  for (const k of Object.values(field.kinds)) assert.ok(byFile.has(clutterModel(k, k.variants[0])), `${k.modelSet}: модель есть`);
  assert.deepEqual(groundTint('#7fb058', '#7fb058'), [1, 1, 1]);
  for (const s of area.surfaces) for (const v of groundTint(s.color, field.tintBase ?? '#7fb058')) assert.ok(v >= 0.6 && v <= 1.3);
  const bad = structuredClone(clutter);
  bad.field!.tintBase = 'green';
  assert.ok(validateClutter(bad, area).some((e) => e.includes('tintBase')));
});
