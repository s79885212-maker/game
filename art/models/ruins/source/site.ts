// Земля под водопадом для fall.py: node site.ts > site_waterfall.json
// Узлы рельефа (шаг 2 м) вокруг точки waterfall в её координатах. Поменялся рельеф или место — снять заново и пересобрать.
import { loadArea, loadTerrainParams } from '../../../../src/world/load.ts';
import { generateTerrain, heightAt } from '../../../../src/world/terrain.ts';

const area = loadArea();
const t = generateTerrain(area, loadTerrainParams());
const p = area.points.find((q) => q.id === 'waterfall')!;
const [x0, x1, z0, z1, step] = [-14, 14, -8, 14, 2];
const h: number[][] = [];
for (let z = z0; z <= z1; z += step) {
  const row: number[] = [];
  for (let x = x0; x <= x1; x += step) row.push(+(heightAt(t, p.pos[0] + x, p.pos[1] + z) - p.y!).toFixed(2));
  h.push(row);
}
console.log(JSON.stringify({ x0, z0, step, h }));
