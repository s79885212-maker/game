// План города для глаз: кварталы, улицы, стена с воротами и участки (готовые и свободные под постройки).
//   npm run city:map  → docs/world/city-plan.svg (по одному файлу на поселение: city-plan-<id>.svg, первый — city-plan.svg)
// Читает data/settlements.json. Координаты — локальные координаты поселения (x — восток, z — юг).

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSettlements } from '../src/world/load.ts';
import { lotCorners } from '../src/world/settlement.ts';
import type { Vec2 } from '../src/world/area.ts';

const ROOT = join(import.meta.dirname, '..');
const data = loadSettlements();
if (!data) {
  console.error('Нет data/settlements.json');
  process.exit(1);
}

// Цвет группы назначения — одинаковый в легенде и на участках.
const GROUP_COLOR: Record<string, string> = {
  Власть: '#b0413e',
  Стража: '#6b5b95',
  'Вера и знание': '#3f7cac',
  Торговля: '#e0a030',
  Ремесло: '#8a6a45',
  Жильё: '#5e9c55',
  Досуг: '#d36f9a',
};
const uses = new Map(data.uses.map((u) => [u.id, u]));
const ZONE_FILL: Record<string, string> = { cobble: '#d9d4cb', earth: '#efe4cf', meadow: '#dcebcf', field: '#efe2a8' };

data.settlements.forEach((s, n) => {
  const pts: Vec2[] = [
    ...(s.zones ?? []).flatMap((z) => z.polygon ?? (z.circle ? ([[z.circle.center[0] - z.circle.radius, z.circle.center[1] - z.circle.radius], [z.circle.center[0] + z.circle.radius, z.circle.center[1] + z.circle.radius]] as Vec2[]) : [])),
    ...(s.lots ?? []).flatMap((l) => lotCorners(l)),
  ];
  const minX = Math.min(...pts.map((p) => p[0])) - 20;
  const maxX = Math.max(...pts.map((p) => p[0])) + 20;
  const minZ = Math.min(...pts.map((p) => p[1])) - 20;
  const maxZ = Math.max(...pts.map((p) => p[1])) + 20;
  const k = 3; // пикселей на метр
  const legendW = 330;
  const w = Math.round((maxX - minX) * k) + legendW;
  const h = Math.round((maxZ - minZ) * k);
  const X = (x: number) => ((x - minX) * k).toFixed(1);
  const Z = (z: number) => ((z - minZ) * k).toFixed(1);
  const path = (ps: Vec2[], close = false) => ps.map((p, i) => `${i ? 'L' : 'M'}${X(p[0])},${Z(p[1])}`).join('') + (close ? 'Z' : '');
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="DejaVu Sans, Arial, sans-serif">`);
  out.push(`<rect width="${w}" height="${h}" fill="#f6f3ea"/>`);
  // Кварталы
  for (const z of s.zones ?? []) {
    const fill = ZONE_FILL[z.surface ?? ''] ?? '#e8e2d2';
    if (z.polygon) out.push(`<path d="${path(z.polygon, true)}" fill="${fill}" stroke="#c9bfa8" stroke-width="1"/>`);
    if (z.circle) out.push(`<circle cx="${X(z.circle.center[0])}" cy="${Z(z.circle.center[1])}" r="${(z.circle.radius * k).toFixed(1)}" fill="${fill}" stroke="#c9bfa8"/>`);
  }
  // Улицы
  for (const r of s.roads ?? []) {
    out.push(`<path d="${path(r.points)}" fill="none" stroke="#a9a398" stroke-width="${(r.width * k).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  // Участки
  for (const lot of s.lots ?? []) {
    const use = uses.get(lot.use);
    const color = GROUP_COLOR[use?.group ?? ''] ?? '#777';
    const c = lotCorners(lot);
    const reserved = lot.status === 'reserved';
    out.push(
      `<path d="${path(c, true)}" fill="${color}" fill-opacity="${reserved ? 0.18 : 0.75}" stroke="${color}" stroke-width="2"${reserved ? ' stroke-dasharray="6 4"' : ''}/>`,
    );
    // Фасад — тёмная черта по передней стороне (видно, куда смотрит вход).
    out.push(`<path d="${path([c[0], c[1]])}" stroke="#3b3326" stroke-width="2"/>`);
  }
  // Подписи — только у участков с именем (особые здания, свободные места); рядовые дома без подписей.
  for (const lot of s.lots ?? []) {
    if (!lot.name) continue;
    const size = Math.max(9, Math.min(13, Math.min(lot.size[0], lot.size[1]) * k * 0.28));
    out.push(`<text x="${X(lot.center[0])}" y="${Z(lot.center[1])}" font-size="${size.toFixed(0)}" text-anchor="middle" dominant-baseline="middle" fill="#111" stroke="#f6f3ea" stroke-width="3" paint-order="stroke">${esc(lot.name)}</text>`);
  }
  // Мелочь: деревья, колодцы, лавки рынка, фонари (опоры столкновения не рисуем).
  const DOT: Record<string, [string, number]> = { oak: ['#5e9c55', 2.2], well: ['#3f7cac', 1.4], market_stall: ['#c4683f', 1.2], lantern: ['#e0a030', 0.5], cart: ['#8a6440', 1], mannequin: ['#777', 0.5] };
  for (const pl of s.placed ?? []) {
    const d = pl.pos && DOT[pl.kind];
    if (d) out.push(`<circle cx="${X(pl.pos![0])}" cy="${Z(pl.pos![1])}" r="${(d[1] * k).toFixed(1)}" fill="${d[0]}"/>`);
  }
  // Стены и ворота
  for (const wall of s.walls ?? []) {
    for (const run of wall.runs) out.push(`<path d="${path(run)}" fill="none" stroke="#5b5346" stroke-width="7" stroke-linejoin="round"/>`);
    for (const g of wall.gates) {
      out.push(`<circle cx="${X(g.pos[0])}" cy="${Z(g.pos[1])}" r="7" fill="#8a2f2a"/>`);
      out.push(`<text x="${X(g.pos[0])}" y="${(Number(Z(g.pos[1])) - 12).toFixed(1)}" font-size="13" font-weight="bold" text-anchor="middle" fill="#8a2f2a">${esc(g.name)}</text>`);
    }
  }
  // Названия кварталов
  for (const z of s.zones ?? []) {
    if (!z.name || z.id === 'city_ground') continue;
    const at = z.labelAt ?? centroid(z.polygon ?? (z.circle ? [z.circle.center] : []));
    if (!at) continue;
    out.push(`<text x="${X(at[0])}" y="${Z(at[1])}" font-size="15" font-style="italic" text-anchor="middle" fill="#6d6352" opacity="0.85">${esc(z.name)}</text>`);
  }
  // Легенда
  const lx = w - legendW + 16;
  out.push(`<text x="${lx}" y="34" font-size="22" font-weight="bold" fill="#222">${esc(s.name)}</text>`);
  out.push(`<text x="${lx}" y="56" font-size="12" fill="#555">север сверху, река Рунь — справа, за стеной</text>`);
  let y = 86;
  for (const [group, color] of Object.entries(GROUP_COLOR)) {
    out.push(`<rect x="${lx}" y="${y - 12}" width="18" height="14" fill="${color}" fill-opacity="0.75"/>`);
    out.push(`<text x="${lx + 26}" y="${y}" font-size="14" fill="#222">${esc(group)}</text>`);
    y += 24;
  }
  y += 8;
  out.push(`<rect x="${lx}" y="${y - 12}" width="18" height="14" fill="#888" fill-opacity="0.75"/><text x="${lx + 26}" y="${y}" font-size="14">дом стоит</text>`);
  y += 24;
  out.push(`<rect x="${lx}" y="${y - 12}" width="18" height="14" fill="#888" fill-opacity="0.18" stroke="#888" stroke-dasharray="4 3"/><text x="${lx + 26}" y="${y}" font-size="14">место под постройку</text>`);
  y += 30;
  const lots = s.lots ?? [];
  const reserved = lots.filter((l) => l.status === 'reserved').length;
  out.push(`<text x="${lx}" y="${y}" font-size="13" fill="#333">Участков: ${lots.length}</text>`);
  out.push(`<text x="${lx}" y="${y + 20}" font-size="13" fill="#333">построено: ${lots.length - reserved}, свободно: ${reserved}</text>`);
  out.push(`<path d="M${lx},${y + 44}h100" stroke="#222" stroke-width="2"/><text x="${lx + 108}" y="${y + 48}" font-size="12">${Math.round(100 / k)} м</text>`);
  // Сколько участков каждого назначения.
  let yy = y + 80;
  const byUse = new Map<string, number>();
  for (const l of lots) byUse.set(l.use, (byUse.get(l.use) ?? 0) + 1);
  for (const [u, n] of [...byUse].sort((a, b) => b[1] - a[1])) {
    out.push(`<text x="${lx}" y="${yy}" font-size="12" fill="#333">${esc(uses.get(u)?.name ?? u)}: ${n}</text>`);
    yy += 17;
  }
  out.push('</svg>');
  const file = join(ROOT, 'docs', 'world', n === 0 ? 'city-plan.svg' : `city-plan-${s.id}.svg`);
  writeFileSync(file, out.join('\n') + '\n');
  console.log(`${s.name}: ${file}`);
});

function centroid(ps: Vec2[]): Vec2 | null {
  if (!ps.length) return null;
  return [ps.reduce((a, p) => a + p[0], 0) / ps.length, ps.reduce((a, p) => a + p[1], 0) / ps.length];
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
