// Карта-превью области из data/area.json → docs/world/area-map.svg
//   npm run area:map
// Рисует зоны поверхностей, реки, обрывы, тропы, точки и маршруты квестов.
// Все данные — из area.json; здесь только правила рисования.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateArea } from '../src/world/area.ts';
import type { Area, AreaPoint, Vec2, Zone } from '../src/world/area.ts';
import { DATA_DIR, loadArea, loadKnownTags } from '../src/world/load.ts';

const OUT = join(import.meta.dirname, '..', 'docs', 'world', 'area-map.svg');
const PX = 2; // пикселей на метр
const PAD = 44; // поле под подписи координат
const LEGEND_W = 360;
const GRID = 50; // шаг сетки, м

const KIND_STYLE: Record<string, { color: string; label: string }> = {
  start: { color: '#2e9e4f', label: 'Старт' },
  npc: { color: '#2f6fd6', label: 'NPC' },
  enemy: { color: '#d6423a', label: 'Враги' },
  puzzle: { color: '#f2b705', label: 'Головоломка' },
  landmark: { color: '#ffffff', label: 'Ориентир' },
};
const QUEST_COLORS = ['#ff7a2a', '#9b5cff', '#00a3a3'];

const area: Area = loadArea();
const problems = validateArea(area, loadKnownTags());
if (problems.length) {
  console.error('В data/area.json есть ошибки:\n- ' + problems.join('\n- '));
  process.exit(1);
}
const tagNames: Record<string, string> = JSON.parse(readFileSync(join(DATA_DIR, 'tags.json'), 'utf8')).names;
const surface = new Map(area.surfaces.map((s) => [s.id, s]));

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const X = (m: number) => PAD + m * PX;
const pts = (list: Vec2[]) => list.map(([x, z]) => `${X(x)},${X(z)}`).join(' ');
const mapPx = area.size * PX;
const W = PAD + mapPx + 30 + LEGEND_W;

/** Заливка поверхности: цвет или узор (лес, болото, скала). */
function fill(id: string): string {
  return ['forest', 'marsh', 'rock'].includes(id) ? `url(#pat-${id})` : surface.get(id)!.color;
}

function zoneShape(z: Zone): string {
  const f = fill(z.surface);
  if (z.polygon) return `<polygon points="${pts(z.polygon)}" fill="${f}" stroke="#00000030" stroke-width="1"/>`;
  const c = z.circle!;
  return `<circle cx="${X(c.center[0])}" cy="${X(c.center[1])}" r="${c.radius * PX}" fill="${f}" stroke="#00000030" stroke-width="1"/>`;
}

function zoneCenter(z: Zone): Vec2 {
  if (z.labelAt) return z.labelAt;
  if (z.circle) return z.circle.center;
  const p = z.polygon!;
  return [p.reduce((s, v) => s + v[0], 0) / p.length, p.reduce((s, v) => s + v[1], 0) / p.length];
}

function heightText(z: Zone): string {
  if (!z.height) return '';
  const [a, b] = z.height;
  return a === b ? `${a} м` : `${a}–${b} м`;
}

/** Текст с белой обводкой, чтобы читался поверх карты. */
function label(x: number, y: number, text: string, opts: { size?: number; weight?: number; anchor?: string; italic?: boolean; color?: string } = {}): string {
  const { size = 12, weight = 500, anchor = 'middle', italic = false, color = '#1d2330' } = opts;
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${italic ? ' font-style="italic"' : ''} fill="${color}" stroke="#ffffffd9" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${esc(text)}</text>`;
}

function marker(p: AreaPoint, n: number | null): string {
  const x = X(p.pos[0]);
  const y = X(p.pos[1]);
  const c = KIND_STYLE[p.kind].color;
  switch (p.kind) {
    case 'start':
      return `<path d="M${x - 8},${y + 7} L${x},${y - 9} L${x + 8},${y + 7} Z" fill="${c}" stroke="#fff" stroke-width="2"/>`;
    case 'enemy':
      return `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" transform="rotate(45 ${x} ${y})" fill="${c}" stroke="#fff" stroke-width="2"/>`;
    case 'puzzle':
      return `<rect x="${x - 9}" y="${y - 9}" width="18" height="18" rx="3" fill="${c}" stroke="#1d2330" stroke-width="1.5"/>` +
        `<text x="${x}" y="${y + 4.5}" font-size="12" font-weight="700" text-anchor="middle" fill="#1d2330">${n}</text>`;
    case 'landmark':
      return `<circle cx="${x}" cy="${y}" r="6" fill="${c}" stroke="#1d2330" stroke-width="2"/>`;
    default:
      return `<circle cx="${x}" cy="${y}" r="6.5" fill="${c}" stroke="#fff" stroke-width="2"/>`;
  }
}

const out: string[] = [];
out.push(''); // заголовок <svg> — в конце, когда известна высота легенды

// Узоры для леса, болота и скал.
const col = (id: string) => surface.get(id)!.color;
out.push(`<defs>
  <pattern id="pat-forest" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="${col('forest')}"/><circle cx="3" cy="3" r="2.6" fill="#2c5e2b"/><circle cx="9" cy="9" r="2.6" fill="#2c5e2b"/></pattern>
  <pattern id="pat-marsh" width="14" height="10" patternUnits="userSpaceOnUse"><rect width="14" height="10" fill="${col('marsh')}"/><path d="M2 7h5M9 3h4" stroke="#3d7fc0" stroke-width="1.5"/></pattern>
  <clipPath id="clip-map"><rect x="${X(0)}" y="${X(0)}" width="${mapPx}" height="${mapPx}"/></clipPath>
  <pattern id="pat-rock" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="${col('rock')}"/><path d="M0 0v8" stroke="#6f6d68" stroke-width="2"/></pattern>
</defs>`);
out.push(`<rect width="100%" height="100%" fill="#f6f4ee"/>`);

// Основа и зоны. Всё, что ниже до сетки, обрезается по краю карты.
out.push('<g clip-path="url(#clip-map)">');
out.push(`<rect x="${X(0)}" y="${X(0)}" width="${mapPx}" height="${mapPx}" fill="${fill(area.base.surface)}"/>`);
for (const z of area.zones) out.push(zoneShape(z));

// Тропы (под реками — мосты и броды видно поверх).
for (const r of area.roads) {
  const dash = r.id === 'serpentine' ? ' stroke-dasharray="7 5"' : '';
  out.push(`<polyline points="${pts(r.points)}" fill="none" stroke="#6b5434" stroke-width="${r.width * PX + 3}" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>`);
  out.push(`<polyline points="${pts(r.points)}" fill="none" stroke="#ead7a8" stroke-width="${r.width * PX}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`);
}

// Реки и броды.
for (const r of area.rivers) {
  out.push(`<polyline points="${pts(r.points)}" fill="none" stroke="${col('water')}" stroke-width="${r.width * PX}" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const s of r.shallows ?? []) {
    out.push(`<circle cx="${X(s[0])}" cy="${X(s[1])}" r="${r.width * PX * 0.55}" fill="#9cc7ea" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 3"/>`);
  }
}

// Обрывы: тёмная кромка и штрихи вниз по склону.
for (const c of area.cliffs) {
  out.push(`<polyline points="${pts(c.points)}" fill="none" stroke="#4a3b2a" stroke-width="12" stroke-dasharray="2 5" opacity="0.6"/>`);
  out.push(`<polyline points="${pts(c.points)}" fill="none" stroke="#4a3b2a" stroke-width="3" stroke-linejoin="round"/>`);
}

// Горы по краю.
const w = area.border.width;
const o = `M${X(0)},${X(0)}h${mapPx}v${mapPx}h-${mapPx}Z`;
const i = `M${X(w)},${X(w)}v${(area.size - 2 * w) * PX}h${(area.size - 2 * w) * PX}v-${(area.size - 2 * w) * PX}Z`;
out.push(`<path d="${o} ${i}" fill="url(#pat-rock)" fill-rule="evenodd"/>`);
out.push(`<rect x="${X(w)}" y="${X(w)}" width="${(area.size - 2 * w) * PX}" height="${(area.size - 2 * w) * PX}" fill="none" stroke="#4a3b2a" stroke-width="1.5" stroke-dasharray="6 4"/>`);
out.push('</g>');

// Сетка и координаты.
for (let m = 0; m <= area.size; m += GRID) {
  out.push(`<line x1="${X(m)}" y1="${X(0)}" x2="${X(m)}" y2="${X(area.size)}" stroke="#00000018"/>`);
  out.push(`<line x1="${X(0)}" y1="${X(m)}" x2="${X(area.size)}" y2="${X(m)}" stroke="#00000018"/>`);
  out.push(`<text x="${X(m)}" y="${PAD - 8}" font-size="11" text-anchor="middle" fill="#6b6f78">${m}</text>`);
  out.push(`<text x="${PAD - 6}" y="${X(m) + 4}" font-size="11" text-anchor="end" fill="#6b6f78">${m}</text>`);
}

// Маршруты квестов — пунктиром по шагам.
const pos = new Map(area.points.map((p) => [p.id, p.pos]));
area.quests.forEach((q, k) => {
  const line = q.steps.map((s) => pos.get(s)!);
  out.push(`<polyline points="${pts(line)}" fill="none" stroke="${QUEST_COLORS[k % QUEST_COLORS.length]}" stroke-width="2.5" stroke-dasharray="2 6" stroke-linecap="round" opacity="0.9"/>`);
});

// Подписи зон (курсив) с высотой.
for (const z of area.zones) {
  if (z.relief === 'keep' || (z.circle && z.circle.radius < 12)) continue;
  const [cx, cz] = zoneCenter(z);
  out.push(label(X(cx), X(cz) - 2, z.name, { size: 13, weight: 600, italic: true, color: '#26301f' }));
  out.push(label(X(cx), X(cz) + 13, heightText(z), { size: 11, italic: true, color: '#4b5340' }));
}
out.push(label(X(area.size / 2), X(w / 2) + 4, `Горы — граница области, ${area.border.height[0]}–${area.border.height[1]} м`, { size: 12, italic: true, color: '#3b342b' }));

// Точки.
let puzzleN = 0;
const puzzleNums = new Map<string, number>();
for (const p of area.points) {
  const n = p.kind === 'puzzle' ? ++puzzleN : null;
  if (n) puzzleNums.set(p.id, n);
  out.push(marker(p, n));
  if (p.kind !== 'puzzle') out.push(label(X(p.pos[0]) + 10, X(p.pos[1]) + 4, p.name, { size: 12, anchor: 'start' }));
}

// Масштаб и север.
const sx = X(area.size) - 20 - 100 * PX;
const sy = X(area.size) + 26;
out.push(`<line x1="${sx}" y1="${sy}" x2="${sx + 100 * PX}" y2="${sy}" stroke="#1d2330" stroke-width="3"/>`);
out.push(`<text x="${sx + 50 * PX}" y="${sy - 6}" font-size="11" text-anchor="middle" fill="#1d2330">100 м</text>`);
out.push(`<text x="${PAD}" y="${sy + 4}" font-size="12" fill="#1d2330">↑ Север · координаты в метрах: x — восток, z — юг</text>`);

// ---------- легенда ----------
let ly = PAD;
const lx = PAD + mapPx + 30;
const line = (text: string, opts: Parameters<typeof label>[3] = {}, dy = 18) => {
  out.push(`<text x="${lx}" y="${ly}" font-size="${opts.size ?? 12}" font-weight="${opts.weight ?? 400}" fill="${opts.color ?? '#1d2330'}">${esc(text)}</text>`);
  ly += dy;
};
line(area.name, { size: 20, weight: 700 }, 20);
line(`Схема области ${area.size}×${area.size} м · черновик`, { size: 12, color: '#6b6f78' }, 26);

line('Поверхности и метки магии', { size: 14, weight: 700 }, 18);
for (const s of area.surfaces) {
  out.push(`<rect x="${lx}" y="${ly - 11}" width="16" height="14" rx="2" fill="${fill(s.id)}" stroke="#00000040"/>`);
  out.push(`<text x="${lx + 24}" y="${ly}" font-size="12" fill="#1d2330"><tspan font-weight="600">${esc(s.name)}</tspan><tspan fill="#6b6f78"> — ${esc(s.tags.map((t) => tagNames[t] ?? t).join(', '))}</tspan></text>`);
  ly += 19;
}
ly += 8;

line('Обозначения', { size: 14, weight: 700 }, 20);
for (const [kind, st] of Object.entries(KIND_STYLE)) {
  out.push(marker({ id: kind, kind: kind as AreaPoint['kind'], name: '', pos: [(lx + 8 - PAD) / PX, (ly - 4 - PAD) / PX] }, kind === 'puzzle' ? 1 : null));
  out.push(`<text x="${lx + 24}" y="${ly}" font-size="12" fill="#1d2330">${esc(st.label)}</text>`);
  ly += 22;
}
const sample = (draw: string, text: string) => {
  out.push(draw);
  out.push(`<text x="${lx + 40}" y="${ly}" font-size="12" fill="#1d2330">${esc(text)}</text>`);
  ly += 20;
};
sample(`<line x1="${lx}" y1="${ly - 4}" x2="${lx + 30}" y2="${ly - 4}" stroke="${col('water')}" stroke-width="8"/>`, 'Река (12 м) и ручей; кружок — брод');
sample(`<line x1="${lx}" y1="${ly - 4}" x2="${lx + 30}" y2="${ly - 4}" stroke="#4a3b2a" stroke-width="3"/>`, `Обрыв плато, ~${area.cliffs[0]?.height ?? 0} м`);
sample(`<line x1="${lx}" y1="${ly - 4}" x2="${lx + 30}" y2="${ly - 4}" stroke="#ead7a8" stroke-width="6"/>`, 'Тропа; пунктир — серпантин');
area.quests.forEach((q, k) => {
  sample(`<line x1="${lx}" y1="${ly - 4}" x2="${lx + 30}" y2="${ly - 4}" stroke="${QUEST_COLORS[k % QUEST_COLORS.length]}" stroke-width="2.5" stroke-dasharray="2 6" stroke-linecap="round"/>`, `Квест «${q.name}»`);
});
ly += 8;

line('Головоломки (у каждой 3+ решения)', { size: 14, weight: 700 }, 20);
for (const p of area.points.filter((p) => p.kind === 'puzzle')) {
  line(`${puzzleNums.get(p.id)}. ${p.name}`, { weight: 600 }, 16);
  for (const s of p.solutions ?? []) line(`   • ${s.text}`, { size: 11, color: '#4b5160' }, 14);
  ly += 4;
}

out.push('</svg>');
// Высота картинки — по карте или по легенде, что длиннее.
const H = Math.max(PAD + mapPx + 40, ly + 10);
out[0] = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, system-ui, sans-serif">`;

mkdirSync(join(OUT, '..'), { recursive: true });
writeFileSync(OUT, out.join('\n'));
console.log(`Карта области: ${OUT}`);
