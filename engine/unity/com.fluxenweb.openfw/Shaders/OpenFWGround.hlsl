// Земля вблизи: рисунок каждого вида земли с объёмом и рельефом от солнца, рваные границы, скала на крутом.
// Те же формулы, что в src/world/ground-shade.ts (там — объяснение каждого шага) и в песочнице (web/ground-material.js).
// Подключать после CBUFFER с OPENFW_GROUND_FIELDS (OpenFWGroundInput.hlsl). Самой земле (ToonTerrain) перед подключением
// нужны OPENFW_GROUND_SURFACE и функции OpenFWGroundNode и OpenFWGroundBase; тропам — только слои.
//
// Все места — в координатах области (x — на восток, z — на юг), как в песочнице: клочья травы и камешки
// оказываются на тех же местах карты. В Unity z смотрит на север, поэтому z здесь переворачивается (OpenFWAreaPoint).
#ifndef OPENFW_GROUND_INCLUDED
#define OPENFW_GROUND_INCLUDED

// Номера слоёв — порядок в src/world/ground-drawings.ts.
#define OPENFW_LAYER_MEADOW 0
#define OPENFW_LAYER_EARTH 1
#define OPENFW_LAYER_ROCK 7

// Точка и направление Unity → координаты области. rect — _GroundRect (minX, minZ, 1/размер).
float2 OpenFWAreaPoint(float3 positionWS, float4 rect)
{
    return float2(positionWS.x - rect.x, -(positionWS.z + rect.y));
}

float3 OpenFWAreaDir(float3 dirWS)
{
    return float3(dirWS.x, dirWS.y, -dirWS.z);
}

float4 OpenFWGroundCell(int k, int i)
{
    return LOAD_TEXTURE2D(_GroundTable, int2(i, k));
}

float4 OpenFWGroundTexel(int k, float2 uv, float2 gx, float2 gy)
{
    return SAMPLE_TEXTURE2D_ARRAY_GRAD(_GroundLayers, sampler_GroundLayers, uv, k, gx, gy);
}

// Шум пятен: уровень уменьшения — по размеру пикселя на земле (px, м), чтобы читать его и в циклах.
float4 OpenFWGroundNoise(float2 p, float tile, float px)
{
    return SAMPLE_TEXTURE2D_LOD(_GroundNoise, sampler_GroundNoise, p / tile, max(0.0, log2(max(px / tile * 256.0, 1e-6))));
}

// ---------- слои ----------

// Числа слоя k (data/ground.json → layers) — строка k таблицы _GroundTable, по четыре в точке.
// dark.w — есть ли второй цвет (камешек, лист, мох), light.w — есть ли третий (лужа, шов).
struct OpenFWGroundLayer { float tile; float contrast; float macro; float depth; float under; float shine; float lowTo; float turn; float4 dark; float4 light; float3 accent; float3 low; };

OpenFWGroundLayer OpenFWGroundRow(int k) {
  OpenFWGroundLayer l;
  float4 a = OpenFWGroundCell(k, 0), b = OpenFWGroundCell(k, 1);
  l.tile = a.x; l.contrast = a.y; l.macro = a.z; l.depth = a.w;
  l.under = b.x; l.shine = b.y; l.lowTo = b.z; l.turn = b.w;
  l.dark = OpenFWGroundCell(k, 2); l.light = OpenFWGroundCell(k, 3); l.accent = OpenFWGroundCell(k, 4).rgb; l.low = OpenFWGroundCell(k, 5).rgb;
  return l;
}

float OpenFWGroundSlope(float v) { return (v * 255.0 - 128.0) / 127.0; }

float2 OpenFWGroundTwist(float2 p, float2 tw) { return float2(p.x * tw.x - p.y * tw.y, p.x * tw.y + p.y * tw.x); }

// Рисунок без объёма: xy — наклон, z — тон (0 — основной цвет), w — высота. Повёрнутый экземпляр прячет повтор плитки.
float4 OpenFWGroundFlat(int k, float turn, float2 p, float2 gx, float2 gy, float tile, float broad) {
  float4 a = OpenFWGroundTexel(k, p / tile, gx / tile, gy / tile);
  float4 d = float4(OpenFWGroundSlope(a.x), OpenFWGroundSlope(a.y), a.z - 0.502, a.w);
  if (turn > 0.5) {
    float2 tw = float2(0.8, 0.6);
    float big = tile * 1.31;
    float4 b = OpenFWGroundTexel(k, OpenFWGroundTwist(p, tw) / big + 0.37, OpenFWGroundTwist(gx, tw) / big, OpenFWGroundTwist(gy, tw) / big);
    // Крупными пятнами, а на границе — тот, что выше: травинка ложится поверх, а не просвечивает.
    float w = smoothstep(-0.12, 0.12, (b.w - a.w) * 0.6 + (broad - 0.5) * 2.0);
    float2 s = float2(OpenFWGroundSlope(b.x), OpenFWGroundSlope(b.y));
    d = lerp(d, float4(s.x * tw.x + s.y * tw.y, -s.x * tw.y + s.y * tw.x, b.z - 0.502, b.w), w);
  }
  return d;
}

// Рисунок с объёмом. view и sun — в осях рисунка (y — поперёк него), near — вблизи 1, вдали 0 (объём не считается).
float4 OpenFWGroundDetail(int k, OpenFWGroundLayer l, float2 p, float2 gx, float2 gy, float zoom, float broad, float3 view, float3 sun, float near, out float shade) {
  float tile = l.tile * zoom, deep = l.depth * near * zoom;
  float4 d = OpenFWGroundFlat(k, l.turn, p, gx, gy, tile, broad);
  shade = 0.0;
  if (deep > 0.0) {
    // Низины видны со сдвигом: взгляд проходит над ними дальше. Два уточнения — и камень закрывает шов за собой.
    float2 slide = view.xz / max(0.3, -view.y);
    float h = d.w;
    [unroll] for (int i = 0; i < 2; i++) {
      d = OpenFWGroundFlat(k, l.turn, p + slide * ((1.0 - h) * deep), gx, gy, tile, broad);
      h = lerp(h, d.w, 0.6);
    }
    p += slide * ((1.0 - h) * deep);
    // Тень: выше ли рисунок на пути к солнцу.
    float2 run = sun.xz * (deep * 0.45 / max(0.25, sun.y));
    shade = smoothstep(0.1, 0.4, OpenFWGroundFlat(k, l.turn, p + run, gx, gy, tile, broad).w - d.w - 0.2) * near;
  }
  float wide = tile * 4.3;
  d.z += (OpenFWGroundTexel(k, (p + float2(0.31, 0.67) * l.tile) / wide, gx / wide, gy / wide).z - 0.502) * l.macro;
  return d;
}

// Цвет слоя: тон, второй и третий цвета. under — земля под живой травой, accent — сколько второго цвета.
float3 OpenFWGroundPaint(OpenFWGroundLayer l, float3 base, float4 d, float under, float accent, float3 view, float3 n) {
  float t = (d.z - under * l.under * (1.0 - d.w * 0.6)) * 2.0 * l.contrast;
  float3 one = float3(1.0, 1.0, 1.0);
  float3 rgb = base * lerp(one, l.dark.rgb, clamp(-t, 0.0, 1.0)) * lerp(one, l.light.rgb, clamp(t, 0.0, 1.0));
  rgb = lerp(rgb, l.accent * (1.0 + d.z), smoothstep(0.63, 0.69, d.w) * accent * l.dark.w);
  // Лужа отражает небо, тем сильнее, чем ниже взгляд.
  float glance = 1.0 - clamp(-dot(view, n), 0.0, 1.0);
  float3 wet = lerp(l.low * (1.0 + d.z), _GroundSky.rgb, l.shine * (0.25 + 0.75 * glance * glance * glance));
  return lerp(rgb, wet, (1.0 - smoothstep(l.lowTo - 0.05, l.lowTo + 0.05, d.w)) * 0.9 * l.light.w);
}

// Рельеф: к солнцу светлее, от солнца — холодная тень, мягкими ступенями.
float3 OpenFWGroundRelief(float3 rgb, float3 bump, float3 n, float3 sun, float shade) {
  float3 v = normalize(n + bump * _DetailRelief.x);
  float delta = dot(v, sun) - dot(n, sun);
  float dark = max(smoothstep(0.02, 0.26, -delta), shade) * _DetailRelief.z;
  return rgb * (1.0 + smoothstep(0.02, 0.24, delta) * _DetailRelief.y * (1.0 - shade)) * lerp(float3(1.0, 1.0, 1.0), _ReliefShadow.rgb, dark);
}

#ifdef OPENFW_GROUND_SURFACE

// ---------- земля ----------

// Скала на склоне: рисунок проецируется сбоку (по x и по z), а не сверху — иначе он растянулся бы полосами.
float3 OpenFWGroundCliff(float3 base, float3 p, float3 gx, float3 gy, float3 n, float3 sun, float broad, float3 view, float near) {
  OpenFWGroundLayer l = OpenFWGroundRow(OPENFW_LAYER_ROCK);
  float2 q = n.xz * n.xz;
  q *= q;
  float w = q.x / max(1e-5, q.x + q.y);
  float sx = n.x < 0.0 ? -1.0 : 1.0, sz = n.z < 0.0 ? -1.0 : 1.0;
  float shadeA, shadeB;
  float4 a = OpenFWGroundDetail(OPENFW_LAYER_ROCK, l, float2(p.z, -p.y), float2(gx.z, -gx.y), float2(gy.z, -gy.y), 2.6, broad, float3(view.z, view.x * sx, -view.y), float3(sun.z, sun.x * sx, -sun.y), near, shadeA);
  float4 b = OpenFWGroundDetail(OPENFW_LAYER_ROCK, l, float2(p.x, -p.y), float2(gx.x, -gx.y), float2(gy.x, -gy.y), 2.6, broad, float3(view.x, view.z * sz, -view.y), float3(sun.x, sun.z * sz, -sun.y), near, shadeB);
  float4 d = lerp(b, a, w);
  return OpenFWGroundRelief(OpenFWGroundPaint(l, base, d, 0.0, 0.45, view, n), float3(b.x * (1.0 - w), -d.y, a.x * w), n, sun, lerp(shadeB, shadeA, w));
}

// Два главных вида земли рядом: узлы карты a и b и доля второго (0..0,5). Границу рвёт шум.
void OpenFWGroundAround(float2 p, float2 noise, out int2 a, out int2 b, out float share) {
  float2 u = (p + (noise - 0.5) * _GroundBlend.x) / (1.0 / (_GroundRect.z * (_GroundRect.w - 1.0)));
  float2 f = u - floor(u);
  int2 i = int2(floor(u));
  int2 at[4];
  at[0] = i; at[1] = i + int2(1, 0); at[2] = i + int2(0, 1); at[3] = i + int2(1, 1);
  float w[4];
  w[0] = (1.0 - f.x) * (1.0 - f.y); w[1] = f.x * (1.0 - f.y); w[2] = (1.0 - f.x) * f.y; w[3] = f.x * f.y;
  float4 c[4];
  float sum[4];
  int j, k;
  [unroll] for (j = 0; j < 4; j++) c[j] = OpenFWGroundNode(at[j]);
  // Вес узла — вместе с такими же соседями.
  [unroll] for (j = 0; j < 4; j++) {
    sum[j] = 0.0;
    [unroll] for (k = 0; k < 4; k++) sum[j] += dot(abs(c[j] - c[k]), float4(1.0, 1.0, 1.0, 1.0)) < 0.0005 ? w[k] : 0.0;
  }
  a = at[0];
  float wa = sum[0], wb = 0.0;
  float4 ca = c[0];
  [unroll] for (j = 1; j < 4; j++) if (sum[j] > wa) { wa = sum[j]; a = at[j]; ca = c[j]; }
  b = a;
  [unroll] for (j = 0; j < 4; j++) if (sum[j] > wb && dot(abs(c[j] - ca), float4(1.0, 1.0, 1.0, 1.0)) >= 0.0005) { wb = sum[j]; b = at[j]; }
  share = wb / (wa + wb);
}

// Один вид земли: rgb и высота рисунка (по ней он ложится на соседний).
float4 OpenFWGroundOne(int2 node, float3 p, float3 gx, float3 gy, float3 n, float3 sun, float broad, float3 view, float near, float under) {
  float4 m = OpenFWGroundNode(node);
  float3 base = OpenFWGroundBase(node, m.rgb, p.xz);
  int k = (int)(m.a * 255.0 + 0.5);
  if (k >= 10) return float4(base, 0.3); // рисунка нет: дно под водой, дёготь
  OpenFWGroundLayer l = OpenFWGroundRow(k);
  float shade;
  float4 d = OpenFWGroundDetail(k, l, p.xz, gx.xz, gy.xz, 1.0, broad, view, sun, near, shade);
  return float4(OpenFWGroundRelief(OpenFWGroundPaint(l, base, d, under, 0.85, view, n), float3(d.x, 0.0, d.y), n, sun, shade), d.w);
}

// Цвет земли: p — место в области, view — от глаза к точке, dist — м до глаза, rock — цвет скалы на склонах.
float3 OpenFWGroundColor(float3 p, float3 n, float3 sun, float3 view, float dist, float3 rock) {
  float3 gx = ddx(p), gy = ddy(p);
  float px = sqrt(length(gx.xz) * length(gy.xz));
  float broad = OpenFWGroundNoise(p.xz, 72.0, px).x;
  float near = 1.0 - smoothstep(_GroundBlend.z * 0.6, _GroundBlend.z, dist);
  // Рядом с героем земля под живой травой в тени: тёмный низ и светлые кончики дают траве толщину.
  float under = 1.0 - smoothstep(_GroundBlend.w * 0.6, _GroundBlend.w, dist);
  float4 clump = OpenFWGroundNoise(p.xz, 14.0, px);
  // Скала выходит из земли рваными языками, а не просвечивает сквозь траву.
  float steep = 1.0 - smoothstep(_RockSlope.y, _RockSlope.x, n.y);
  steep = smoothstep(0.35, 0.65, steep + (clump.y + OpenFWGroundNoise(p.xz, 4.6, px).x - 1.0) * 4.0 * steep * (1.0 - steep));
  float3 rgb = float3(0.0, 0.0, 0.0);
  if (steep < 1.0) {
    int2 na, nb;
    float share;
    OpenFWGroundAround(p.xz, clump.wz, na, nb, share);
    float4 a = OpenFWGroundOne(na, p, gx, gy, n, sun, broad, view, near, under);
    float from = 0.5 - _GroundBlend.y;
    if (share > from) {
      float4 b = OpenFWGroundOne(nb, p, gx, gy, n, sun, broad, view, near, under);
      a = lerp(a, b, smoothstep(-0.1, 0.1, (share - 0.5) / _GroundBlend.y * 0.6 + (b.w - a.w) * (share - from) / _GroundBlend.y));
    }
    rgb = a.rgb;
  }
  if (steep > 0.0) rgb = lerp(rgb, OpenFWGroundCliff(rock, p, gx, gy, n, sun, broad, view, near), steep);
  return rgb;
}

#endif

#endif
