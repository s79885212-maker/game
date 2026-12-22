// Кусок настоящего мира для world.py: земля, вода, поверхности, объекты.
//   node patch.ts x z радиус шаг кусок.json [x z радиус шаг ещё.json …]
import { writeFileSync } from 'node:fs';
import { loadArea, loadProps, loadTerrainParams } from '../../../../src/world/load.ts';
import { placeProps, propVariant } from '../../../../src/world/props.ts';
import { generateTerrain, heightAt, surfaceAt, waterAt } from '../../../../src/world/terrain.ts';

const area = loadArea();
const params = loadProps();
const t = generateTerrain(area, loadTerrainParams());
const props = placeProps(area, t, params).filter((p) => !p.kind.startsWith('collider'));
const kinds = new Map(params.kinds.map((k) => [k.id, k]));
const jobs = process.argv.slice(2);
while (jobs.length) {
  const [x, z, r, step] = jobs.splice(0, 4).map(Number);
  const n = Math.round((2 * r) / step) + 1;
  const h: number[] = [], w: (number | null)[] = [], s: string[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [px, pz] = [x - r + i * step, z - r + j * step];
      h.push(+heightAt(t, px, pz).toFixed(3));
      w.push(waterAt(t, px, pz));
      s.push(area.surfaces[surfaceAt(t, px, pz)].color);
    }
  }
  const near = props.filter((p) => Math.abs(p.x - x) < r && Math.abs(p.z - z) < r);
  writeFileSync(jobs.shift()!, JSON.stringify({ x, z, r, step, n, h, w, s,
    props: near.map((p) => [p.kind, p.x, p.y, p.z, p.rot, p.scale, propVariant(p, kinds.get(p.kind)!.modelVariants ?? 1)]) }));
}
