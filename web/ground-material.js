// Земля вблизи в песочнице: рисунок каждого вида земли с объёмом и рельефом от солнца, рваные границы, скала на склонах,
// дорога с колеями и клочьями травы.
// Те же формулы, что в src/world/ground-shade.ts (там — объяснение каждого шага) и в Unity (Shaders/OpenFWGround.hlsl).
// Числа — data/ground.json. Свет, тени и туман считает обычный MeshLambertMaterial: здесь меняется только цвет до света.
//
// Цвет в three.js линейный: цвета приходят через THREE.Color (он переводит #rrggbb сам), оттенки — отношением цветов.

import * as THREE from 'three';
import { GROUND_LAYERS, groundTexture, NOISE_SIZE, noiseTexture, STONE } from './world/ground-textures.js';
import { CLIFF_ZOOM, groundMap, MACRO_SCALE, NOISE_TILE, TWIST } from './world/ground-shade.js';

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));

/** Общая часть шейдера земли и дороги. gp — место в координатах области, gn и gs — нормаль и солнце в мире. */
export const GROUND_GLSL = `
uniform sampler2DArray uGroundLayers; // рисунки слоёв: xy — наклон, z — тон, w — высота
uniform highp sampler2D uGroundTable; // числа слоёв: строка — слой
uniform sampler2D uGroundNoise;
uniform sampler2D uGroundMap; // узлы рельефа: цвет поверхности и номер слоя (groundMap)
uniform vec2 uGroundMapSize; // шаг узлов, м; узлов на сторону
uniform vec3 uRelief; // наклон, свет, тень
uniform vec4 uGroundBlend; // граница: рваность м, ширина; докуда виден объём м; докуда живая трава м
uniform vec2 uSteep; // косинус уклона, с которого начинается скала, и с которого только она
uniform vec3 uReliefShadow, uGroundSky, uSteepColor;

vec4 groundCell(int k, int i) { return texelFetch(uGroundTable, ivec2(i, k), 0); }
vec4 groundTexel(int k, vec2 uv, vec2 gx, vec2 gy) { return textureGrad(uGroundLayers, vec3(uv, float(k)), gx, gy); }
vec4 groundNode(ivec2 at) { return texelFetch(uGroundMap, clamp(at, ivec2(0), ivec2(uGroundMapSize.y - 1.0)), 0); }
vec3 groundBase(ivec2 at, vec3 color, vec2 p) { return color; }

// Шум пятен: уровень уменьшения — по размеру пикселя на земле (px, м), чтобы читать его и в циклах.
vec4 groundNoise(vec2 p, float tile, float px) {
  return textureLod(uGroundNoise, p / tile, max(0.0, log2(max(px / tile * ${f(NOISE_SIZE)}, 1e-6))));
}

// ---------- слои ----------

// Числа слоя k (data/ground.json → layers) — строка k таблицы uGroundTable, по четыре в точке.
// dark.w — есть ли второй цвет (камешек, лист, мох), light.w — есть ли третий (лужа, шов).
struct GroundLayer { float tile; float contrast; float macro; float depth; float under; float shine; float lowTo; float turn; vec4 dark; vec4 light; vec3 accent; vec3 low; };

GroundLayer groundRow(int k) {
  GroundLayer l;
  vec4 a = groundCell(k, 0), b = groundCell(k, 1);
  l.tile = a.x; l.contrast = a.y; l.macro = a.z; l.depth = a.w;
  l.under = b.x; l.shine = b.y; l.lowTo = b.z; l.turn = b.w;
  l.dark = groundCell(k, 2); l.light = groundCell(k, 3); l.accent = groundCell(k, 4).rgb; l.low = groundCell(k, 5).rgb;
  return l;
}

float groundSlope(float v) { return (v * 255.0 - 128.0) / 127.0; }

vec2 groundTwist(vec2 p, vec2 tw) { return vec2(p.x * tw.x - p.y * tw.y, p.x * tw.y + p.y * tw.x); }

// Рисунок без объёма: xy — наклон, z — тон (0 — основной цвет), w — высота. Повёрнутый экземпляр прячет повтор плитки.
vec4 groundFlat(int k, float turn, vec2 p, vec2 gx, vec2 gy, float tile, float broad) {
  vec4 a = groundTexel(k, p / tile, gx / tile, gy / tile);
  vec4 d = vec4(groundSlope(a.x), groundSlope(a.y), a.z - 0.502, a.w);
  if (turn > 0.5) {
    vec2 tw = vec2(${f(TWIST.cos)}, ${f(TWIST.sin)});
    float big = tile * ${f(TWIST.scale)};
    vec4 b = groundTexel(k, groundTwist(p, tw) / big + ${f(TWIST.shift)}, groundTwist(gx, tw) / big, groundTwist(gy, tw) / big);
    // Крупными пятнами, а на границе — тот, что выше: травинка ложится поверх, а не просвечивает.
    float w = smoothstep(-0.12, 0.12, (b.w - a.w) * 0.6 + (broad - 0.5) * 2.0);
    vec2 s = vec2(groundSlope(b.x), groundSlope(b.y));
    d = mix(d, vec4(s.x * tw.x + s.y * tw.y, -s.x * tw.y + s.y * tw.x, b.z - 0.502, b.w), w);
  }
  return d;
}

// Рисунок с объёмом. view и sun — в осях рисунка (y — поперёк него), near — вблизи 1, вдали 0 (объём не считается).
vec4 groundDetail(int k, GroundLayer l, vec2 p, vec2 gx, vec2 gy, float zoom, float broad, vec3 view, vec3 sun, float near, out float shade) {
  float tile = l.tile * zoom, deep = l.depth * near * zoom;
  vec4 d = groundFlat(k, l.turn, p, gx, gy, tile, broad);
  shade = 0.0;
  if (deep > 0.0) {
    // Низины видны со сдвигом: взгляд проходит над ними дальше. Два уточнения — и камень закрывает шов за собой.
    vec2 slide = view.xz / max(0.3, -view.y);
    float h = d.w;
    for (int i = 0; i < 2; i++) {
      d = groundFlat(k, l.turn, p + slide * ((1.0 - h) * deep), gx, gy, tile, broad);
      h = mix(h, d.w, 0.6);
    }
    p += slide * ((1.0 - h) * deep);
    // Тень: выше ли рисунок на пути к солнцу.
    vec2 run = sun.xz * (deep * 0.45 / max(0.25, sun.y));
    shade = smoothstep(0.1, 0.4, groundFlat(k, l.turn, p + run, gx, gy, tile, broad).w - d.w - 0.2) * near;
  }
  float wide = tile * ${f(MACRO_SCALE)};
  d.z += (groundTexel(k, (p + vec2(0.31, 0.67) * l.tile) / wide, gx / wide, gy / wide).z - 0.502) * l.macro;
  return d;
}

// Цвет слоя: тон, второй и третий цвета. under — земля под живой травой, accent — сколько второго цвета.
vec3 groundPaint(GroundLayer l, vec3 base, vec4 d, float under, float accent, vec3 view, vec3 n) {
  float t = (d.z - under * l.under * (1.0 - d.w * 0.6)) * 2.0 * l.contrast;
  vec3 one = vec3(1.0, 1.0, 1.0);
  vec3 rgb = base * mix(one, l.dark.rgb, clamp(-t, 0.0, 1.0)) * mix(one, l.light.rgb, clamp(t, 0.0, 1.0));
  rgb = mix(rgb, l.accent * (1.0 + d.z), smoothstep(${f(STONE - 0.03)}, ${f(STONE + 0.03)}, d.w) * accent * l.dark.w);
  // Лужа отражает небо, тем сильнее, чем ниже взгляд.
  float glance = 1.0 - clamp(-dot(view, n), 0.0, 1.0);
  vec3 wet = mix(l.low * (1.0 + d.z), uGroundSky, l.shine * (0.25 + 0.75 * glance * glance * glance));
  return mix(rgb, wet, (1.0 - smoothstep(l.lowTo - 0.05, l.lowTo + 0.05, d.w)) * 0.9 * l.light.w);
}

// Рельеф: к солнцу светлее, от солнца — холодная тень, мягкими ступенями.
vec3 groundRelief(vec3 rgb, vec3 bump, vec3 n, vec3 sun, float shade) {
  vec3 v = normalize(n + bump * uRelief.x);
  float delta = dot(v, sun) - dot(n, sun);
  float dark = max(smoothstep(0.02, 0.26, -delta), shade) * uRelief.z;
  return rgb * (1.0 + smoothstep(0.02, 0.24, delta) * uRelief.y * (1.0 - shade)) * mix(vec3(1.0, 1.0, 1.0), uReliefShadow, dark);
}

// ---------- земля ----------

// Скала на склоне: рисунок проецируется сбоку (по x и по z), а не сверху — иначе он растянулся бы полосами.
vec3 groundCliff(vec3 base, vec3 p, vec3 gx, vec3 gy, vec3 n, vec3 sun, float broad, vec3 view, float near) {
  GroundLayer l = groundRow(${GROUND_LAYERS.indexOf('rock')});
  vec2 q = n.xz * n.xz;
  q *= q;
  float w = q.x / max(1e-5, q.x + q.y);
  float sx = n.x < 0.0 ? -1.0 : 1.0, sz = n.z < 0.0 ? -1.0 : 1.0;
  float shadeA, shadeB;
  vec4 a = groundDetail(${GROUND_LAYERS.indexOf('rock')}, l, vec2(p.z, -p.y), vec2(gx.z, -gx.y), vec2(gy.z, -gy.y), ${f(CLIFF_ZOOM)}, broad, vec3(view.z, view.x * sx, -view.y), vec3(sun.z, sun.x * sx, -sun.y), near, shadeA);
  vec4 b = groundDetail(${GROUND_LAYERS.indexOf('rock')}, l, vec2(p.x, -p.y), vec2(gx.x, -gx.y), vec2(gy.x, -gy.y), ${f(CLIFF_ZOOM)}, broad, vec3(view.x, view.z * sz, -view.y), vec3(sun.x, sun.z * sz, -sun.y), near, shadeB);
  vec4 d = mix(b, a, w);
  return groundRelief(groundPaint(l, base, d, 0.0, 0.45, view, n), vec3(b.x * (1.0 - w), -d.y, a.x * w), n, sun, mix(shadeB, shadeA, w));
}

// Два главных вида земли рядом: узлы карты a и b и доля второго (0..0,5). Границу рвёт шум.
void groundAround(vec2 p, vec2 noise, out ivec2 a, out ivec2 b, out float share) {
  vec2 u = (p + (noise - 0.5) * uGroundBlend.x) / uGroundMapSize.x;
  vec2 f = u - floor(u);
  ivec2 i = ivec2(floor(u));
  ivec2 at[4];
  at[0] = i; at[1] = i + ivec2(1, 0); at[2] = i + ivec2(0, 1); at[3] = i + ivec2(1, 1);
  float w[4];
  w[0] = (1.0 - f.x) * (1.0 - f.y); w[1] = f.x * (1.0 - f.y); w[2] = (1.0 - f.x) * f.y; w[3] = f.x * f.y;
  vec4 c[4];
  float sum[4];
  int j, k;
  for (j = 0; j < 4; j++) c[j] = groundNode(at[j]);
  // Вес узла — вместе с такими же соседями.
  for (j = 0; j < 4; j++) {
    sum[j] = 0.0;
    for (k = 0; k < 4; k++) sum[j] += dot(abs(c[j] - c[k]), vec4(1.0, 1.0, 1.0, 1.0)) < 0.0005 ? w[k] : 0.0;
  }
  a = at[0];
  float wa = sum[0], wb = 0.0;
  vec4 ca = c[0];
  for (j = 1; j < 4; j++) if (sum[j] > wa) { wa = sum[j]; a = at[j]; ca = c[j]; }
  b = a;
  for (j = 0; j < 4; j++) if (sum[j] > wb && dot(abs(c[j] - ca), vec4(1.0, 1.0, 1.0, 1.0)) >= 0.0005) { wb = sum[j]; b = at[j]; }
  share = wb / (wa + wb);
}

// Один вид земли: rgb и высота рисунка (по ней он ложится на соседний).
vec4 groundOne(ivec2 node, vec3 p, vec3 gx, vec3 gy, vec3 n, vec3 sun, float broad, vec3 view, float near, float under) {
  vec4 m = groundNode(node);
  vec3 base = groundBase(node, m.rgb, p.xz);
  int k = int(m.a * 255.0 + 0.5);
  if (k >= ${GROUND_LAYERS.length}) return vec4(base, 0.3); // рисунка нет: дно под водой, дёготь
  GroundLayer l = groundRow(k);
  float shade;
  vec4 d = groundDetail(k, l, p.xz, gx.xz, gy.xz, 1.0, broad, view, sun, near, shade);
  return vec4(groundRelief(groundPaint(l, base, d, under, 0.85, view, n), vec3(d.x, 0.0, d.y), n, sun, shade), d.w);
}

// Цвет земли: p — место в области, view — от глаза к точке, dist — м до глаза, rock — цвет скалы на склонах.
vec3 groundColor(vec3 p, vec3 n, vec3 sun, vec3 view, float dist, vec3 rock) {
  vec3 gx = dFdx(p), gy = dFdy(p);
  float px = sqrt(length(gx.xz) * length(gy.xz));
  float broad = groundNoise(p.xz, ${f(NOISE_TILE.broad)}, px).x;
  float near = 1.0 - smoothstep(uGroundBlend.z * 0.6, uGroundBlend.z, dist);
  // Рядом с героем земля под живой травой в тени: тёмный низ и светлые кончики дают траве толщину.
  float under = 1.0 - smoothstep(uGroundBlend.w * 0.6, uGroundBlend.w, dist);
  vec4 clump = groundNoise(p.xz, ${f(NOISE_TILE.clump)}, px);
  // Скала выходит из земли рваными языками, а не просвечивает сквозь траву.
  float steep = 1.0 - smoothstep(uSteep.y, uSteep.x, n.y);
  steep = smoothstep(0.35, 0.65, steep + (clump.y + groundNoise(p.xz, ${f(NOISE_TILE.fray)}, px).x - 1.0) * 4.0 * steep * (1.0 - steep));
  vec3 rgb = vec3(0.0, 0.0, 0.0);
  if (steep < 1.0) {
    ivec2 na, nb;
    float share;
    groundAround(p.xz, clump.wz, na, nb, share);
    vec4 a = groundOne(na, p, gx, gy, n, sun, broad, view, near, under);
    float from = 0.5 - uGroundBlend.y;
    if (share > from) {
      vec4 b = groundOne(nb, p, gx, gy, n, sun, broad, view, near, under);
      a = mix(a, b, smoothstep(-0.1, 0.1, (share - 0.5) / uGroundBlend.y * 0.6 + (b.w - a.w) * (share - from) / uGroundBlend.y));
    }
    rgb = a.rgb;
  }
  if (steep > 0.0) rgb = mix(rgb, groundCliff(rock, p, gx, gy, n, sun, broad, view, near), steep);
  return rgb;
}
`;

/** Дорога: road — e, q, вбок по x и z (paths.ts → PathRibbon.road), turf — вокруг трава или голая земля. */
export const ROAD_GLSL = `
uniform vec4 uRoadGrass;  // сдвиг, клочья, бахрома, травинки, м
uniform vec4 uRoadShape;  // мягкость края, половина ширины колеи, глубина колеи, темнота колеи
uniform vec4 uRoadBorder; // тень у травы: ширина, сила; сухая кромка: ширина, сила
uniform vec2 uRoadMiddle; // от колеи, м; сколько травы
uniform vec4 uRoadBank;   // насколько ниже дёрна, ширина обрыва, высота травы для тени, докуда видно, м
uniform vec3 uRoadCenter, uRoadWorn, uRoadRut, uRoadEdge;

// Профиль колеи 0..1: плавный жёлоб, снаружи — выдавленный валик (минус).
float rutProfile(float q, float halfW) {
  float a = abs(q) / halfW;
  return 1.0 - smoothstep(0.25, 1.0, a) - 0.3 * smoothstep(0.9, 1.35, a) * (1.0 - smoothstep(1.45, 2.3, a));
}

// Дно дороги в точке p + d: x — глубина под дёрном, м (минус — трава над ним), y — маска травы, м (плюс — трава),
// z — насколько утоплено 0..1, w — колея. road — e, q и вбок по x и z; turf — вокруг трава 1 или голая земля 0
// (в городе ни обрыва, ни травы посередине); near — вблизи 1, вдали дорога плоская.
vec4 roadFloor(vec4 road, float turf, vec2 p, vec2 d, float px, float near) {
  bool ruts = road.y < 5.0;
  float side = dot(d, road.zw);
  float e = road.x + side, q = road.y + (ruts ? side : 0.0);
  vec4 broad = groundNoise(p + d, ${f(NOISE_TILE.broad)}, px), clump = groundNoise(p + d, ${f(NOISE_TILE.clump)}, px), fray = groundNoise(p + d, ${f(NOISE_TILE.fray)}, px);
  float wobble = (fray.y - 0.5) * uRoadGrass.z;
  float edge = e + uRoadGrass.x + (clump.x - 0.5) * uRoadGrass.y + wobble;
  float inner = q + (1.0 - turf) * 9.0;
  float middle = -inner - uRoadMiddle.x + min(0.0, (broad.z - 1.0 + uRoadMiddle.y) * 1.6) + wobble * 0.7;
  float g = max(edge, inner > 5.0 ? -9.0 : middle);
  float sunk = smoothstep(0.0, mix(0.4, uRoadBank.y, turf), -g);
  float wear = ruts ? mix(0.6, 1.0, smoothstep(0.35, 0.6, broad.y)) : 0.0;
  float inRut = ruts ? rutProfile(q + (clump.y - 0.5) * 0.14 + (fray.z - 0.5) * 0.1, uRoadShape.y) * wear : 0.0;
  float depth = sunk * (uRoadBank.x * turf + uRoadShape.z * inRut + (fray.x - 0.5) * 0.03) - smoothstep(0.0, 0.3, g) * uRoadBank.z * turf;
  return vec4(depth * near, g, sunk, inRut);
}

// Дорога вблизи: цвет и непрозрачность. Лента лежит на уровне дёрна, луч взгляда (view — от глаза к точке)
// идёт сквозь неё до дна; к солнцу — второй луч, за тенью от дёрна, травы и края колеи.
vec4 roadColor(vec4 road, float turf, vec2 p, vec3 n, vec3 sun, vec3 view, float dist) {
  vec2 gx = dFdx(p), gy = dFdy(p);
  float px = sqrt(length(gx) * length(gy));
  float near = 1.0 - smoothstep(uRoadBank.w * 0.6, uRoadBank.w, dist);
  GroundLayer earth = groundRow(${GROUND_LAYERS.indexOf('earth')});
  float grassTile = groundCell(${GROUND_LAYERS.indexOf('meadow')}, 0).x;
  vec4 top = roadFloor(road, turf, p, vec2(0.0, 0.0), px, near);
  float blade = groundTexel(${GROUND_LAYERS.indexOf('meadow')}, p / grassTile, gx / grassTile, gy / grassTile).w;
  float soft = max(mix(0.35, uRoadShape.x, turf), px);
  float alpha = 1.0 - smoothstep(-soft, soft, top.y + (blade - 0.5) * uRoadGrass.w * turf);

  vec2 d = vec2(0.0, 0.0);
  vec4 hit = top;
  if (near > 0.0) {
    vec2 slide = view.xz / max(0.16, -view.y);
    float deepest = (uRoadBank.x + uRoadShape.z + 0.015) * near;
    float lo = 0.0, hi = 0.0;
    bool found = false;
    for (int k = 1; k <= 6; k++) {
      if (!found) {
        float t = deepest * float(k) / 6.0;
        if (max(0.0, roadFloor(road, turf, p, slide * t, px, near).x) <= t) { found = true; hi = t; } else lo = t;
      }
    }
    // Дно между двумя шагами — уточняем делением пополам, иначе стенка обрыва идёт ступеньками.
    for (int j = 0; j < 4; j++) {
      float m = (lo + hi) * 0.5;
      if (max(0.0, roadFloor(road, turf, p, slide * m, px, near).x) > m) lo = m; else hi = m;
    }
    if (found) d = slide * hi;
    hit = roadFloor(road, turf, p, d, px, near);
  }
  vec2 h = p + d;
  float flatShade;
  vec4 det = groundDetail(${GROUND_LAYERS.indexOf('earth')}, earth, h, gx, gy, 1.0, groundNoise(h, ${f(NOISE_TILE.broad)}, px).x, view, sun, 0.0, flatShade);

  vec3 rgb = mix(uRoadCenter, uRoadWorn, smoothstep(0.4, 0.7, groundNoise(h, ${f(NOISE_TILE.clump)}, px).z) * 0.6);
  rgb = mix(rgb, uRoadRut, clamp(hit.w, 0.0, 1.0) * uRoadShape.w);
  rgb = mix(rgb, uRoadEdge, smoothstep(-uRoadBorder.z, 0.0, hit.y) * uRoadBorder.w * turf);
  rgb = groundPaint(earth, rgb, det, 0.0, 0.85, view, n);
  // Стенка обрыва под дёрном — сырая тёмная земля.
  rgb = mix(rgb, uRoadRut * (0.95 + det.z), smoothstep(0.1, 0.7, (1.0 - hit.z) * near) * 0.8 * turf);

  float low = max(0.0, hit.x), shade = 0.0;
  vec2 slope = det.xy;
  if (near > 0.0) {
    float s = 0.035;
    slope.x += clamp((max(0.0, roadFloor(road, turf, p, d + vec2(s, 0.0), px, near).x) - low) / s, -0.9, 0.9);
    slope.y += clamp((max(0.0, roadFloor(road, turf, p, d + vec2(0.0, s), px, near).x) - low) / s, -0.9, 0.9);
    float rise = low + uRoadBank.z * turf * near;
    vec2 run = sun.xz * rise / max(0.2, sun.y);
    for (int i = 0; i < 4; i++) {
      float t = (float(i) + 0.5) / 4.0;
      shade = max(shade, smoothstep(0.004, 0.035, low - rise * t - roadFloor(road, turf, p, d + run * t, px, near).x));
    }
  }
  rgb = groundRelief(rgb, vec3(slope.x, 0.0, slope.y), n, sun, 0.0);
  float under = max(shade, (1.0 - smoothstep(0.0, uRoadBorder.x, -hit.y)) * 0.6 * turf) * uRoadBorder.y;
  return vec4(rgb * mix(vec3(1.0, 1.0, 1.0), uReliefShadow * 0.8, under), alpha);
}
`;

function dataTexture(t) {
  const tex = new THREE.DataTexture(t.data, t.size, t.size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8; // земля видна под острым углом: без этого рисунок вдали мылится (three.js сам урежет до возможного)
  tex.needsUpdate = true;
  return tex;
}

/**
 * Рисунки всех слоёв одной текстурой-стопкой. Рисуются в фоновом потоке (ground-worker.js): вся земля — несколько
 * секунд работы. Пока рисунка нет, слой ровный — просто цвет поверхности.
 */
function layerTextures(params) {
  const n = params.textures.sizeWeb, bytes = n * n * 4;
  const data = new Uint8Array(bytes * GROUND_LAYERS.length).fill(128);
  const tex = new THREE.DataArrayTexture(data, n, n, GROUND_LAYERS.length);
  tex.format = THREE.RGBAFormat;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8; // земля видна под острым углом: без этого рисунок вдали мылится (three.js сам урежет до возможного)
  tex.needsUpdate = true;
  // Первый раз на видеокарту уходит вся стопка, дальше — только новый слой.
  let sent = false;
  tex.onUpdate = () => (sent = true);
  const put = (k, layer) => {
    data.set(layer, k * bytes);
    if (sent) tex.addLayerUpdate(k);
    tex.needsUpdate = true;
  };
  const drawn = new Set();
  // Без фонового потока — здесь же, по слою за кадр.
  const drawHere = () => {
    const k = GROUND_LAYERS.findIndex((_, i) => !drawn.has(i));
    if (k < 0) return;
    drawn.add(k);
    put(k, groundTexture(GROUND_LAYERS[k], n, params.layers[GROUND_LAYERS[k]]).data);
    setTimeout(drawHere, 30);
  };
  try {
    const worker = new Worker(new URL('./ground-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: m }) => {
      drawn.add(m.k);
      put(m.k, m.data);
      if (drawn.size === GROUND_LAYERS.length) worker.terminate();
    };
    worker.onerror = () => {
      worker.terminate();
      drawHere();
    };
    worker.postMessage({ size: n, layers: params.layers });
  } catch {
    drawHere();
  }
  return tex;
}

/** Числа слоёв таблицей (GroundLayer в шейдере): строка — слой, шесть точек по четыре числа. */
function layerTable(params) {
  const color = (hex) => new THREE.Color(hex).toArray();
  const rows = GROUND_LAYERS.flatMap((id) => {
    const l = params.layers[id], base = color(l.base);
    const ratio = (hex) => color(hex).map((v, k) => v / base[k]);
    return [
      l.tile, l.contrast, l.macro, l.depth,
      l.under, l.low?.shine ?? 0, l.low?.to ?? 0, l.turn ? 1 : 0,
      ...ratio(l.dark), l.accent ? 1 : 0,
      ...ratio(l.light), l.low ? 1 : 0,
      ...color(l.accent ?? '#000000'), 0,
      ...color(l.low?.color ?? '#000000'), 0,
    ];
  });
  const tex = new THREE.DataTexture(new Float32Array(rows), 6, GROUND_LAYERS.length, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Материалы земли и дороги. params — data/ground.json, paths — data/paths.json (цвета дороги и ширина колеи), area и
 * surface — поверхности по узлам рельефа (под натуральной дорогой — соседняя трава), t — рельеф. at — начало координат
 * сцены в области [x, y, z]: рисунок привязан к карте, а не к сцене. noise — шум для маски травы.
 */
export function createGroundLook(params, paths, area, t, surface, at) {
  const noise = noiseTexture(params.textures.seed);
  const color = (hex) => new THREE.Color(hex);
  const map = new THREE.DataTexture(groundMap(params, area, surface), t.res, t.res, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace; // цвета поверхностей — sRGB, номер слоя в альфе это не трогает
  map.needsUpdate = true;
  const { grass, middle, edgeShade, dry, rut, bank } = params.road;
  const value = (v) => ({ value: v });
  const shared = {
    uGroundOrigin: value(new THREE.Vector3(...at)),
    uGroundLayers: value(layerTextures(params)),
    uGroundTable: value(layerTable(params)),
    uGroundNoise: value(dataTexture(noise)),
    uGroundMap: value(map),
    uGroundMapSize: value(new THREE.Vector2(t.cell, t.res)),
    uRelief: value(new THREE.Vector3(params.relief.strength, params.relief.lit, params.relief.shade)),
    uReliefShadow: value(color(params.relief.shadow)),
    uGroundSky: value(color(params.sky)),
    uGroundBlend: value(new THREE.Vector4(params.blend.warp, params.blend.mix, params.blend.far, params.grassFar)),
    uSteep: value(new THREE.Vector2(...params.steep.slope.map((deg) => Math.cos((deg * Math.PI) / 180)))),
    uSteepColor: value(color(params.steep.color)),
  };
  const roadOnly = {
    uRoadGrass: value(new THREE.Vector4(grass.shift, grass.clump, grass.fray, grass.blades)),
    uRoadShape: value(new THREE.Vector4(grass.soft, (paths?.ruts.width ?? 0.45) / 2, rut.depth, rut.dark)),
    uRoadBorder: value(new THREE.Vector4(edgeShade.width, edgeShade.strength, dry.width, dry.strength)),
    uRoadBank: value(new THREE.Vector4(bank.depth, bank.width, bank.turf, bank.far)),
    uRoadMiddle: value(new THREE.Vector2(middle.from, middle.amount)),
    ...(paths ? {
      uRoadCenter: value(color(paths.colors.center)),
      uRoadWorn: value(color(paths.colors.worn)),
      uRoadRut: value(color(paths.colors.rut)),
      uRoadEdge: value(color(paths.colors.edge)),
    } : {}),
  };

  /** Дописывает в материал рисунок земли: paint — строка GLSL, меняющая diffuseColor (gp, gn, gs уже посчитаны). */
  function paint(mat, key, uniforms, extra, attr, line) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = `${attr}uniform vec3 uGroundOrigin;\nvarying vec3 vGroundAt;\nvarying vec3 vGroundN;\nvarying vec3 vGroundW;\n` + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGroundW = (modelMatrix * vec4(position, 1.0)).xyz;
        vGroundAt = vGroundW + uGroundOrigin;
        vGroundN = normal; // меши земли и дороги не повёрнуты
        ${attr ? 'vRoad = road;\nvTurf = turf;' : ''}`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', `varying vec3 vGroundAt;\nvarying vec3 vGroundN;\nvarying vec3 vGroundW;\n${attr ? 'varying vec4 vRoad;\nvarying float vTurf;\n' : ''}${GROUND_GLSL}${extra}\nvoid main() {`)
        .replace(
          '#include <color_fragment>',
          `vec3 gn = normalize(vGroundN);
          float gd = distance(vGroundW, cameraPosition);
          #if NUM_DIR_LIGHTS > 0
            vec3 gs = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
          #else
            vec3 gs = vec3(0.0, 1.0, 0.0);
          #endif
          ${line}`,
        );
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  }

  return {
    noise,
    /** Земля: цвет и слой узлов — из карты uGroundMap, цвет вершин не нужен. */
    ground: paint(new THREE.MeshLambertMaterial(), 'ground', shared, '', '', 'diffuseColor.rgb = groundColor(vGroundAt, gn, gs, (vGroundW - cameraPosition) / gd, gd, uSteepColor);'),
    /** Дорога: лента с атрибутами road и turf, край и середина — по маске травы. */
    road: paint(
      new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
      'road',
      { ...shared, ...roadOnly },
      ROAD_GLSL,
      'attribute vec4 road;\nattribute float turf;\nvarying vec4 vRoad;\nvarying float vTurf;\n',
      'diffuseColor = roadColor(vRoad, vTurf, vGroundAt.xz, gn, gs, (vGroundW - cameraPosition) / gd, gd);\nif (diffuseColor.a < 0.004) discard;',
    ),
  };
}
