// Математика воды: рябь по течению, глубина, блики, пена, солнечная сетка на дне. Один файл на Unity (ToonWater.shader)
// и на песочницу: web/valley-water.js читает его же и меняет слова HLSL на GLSL (float3 → vec3, lerp → mix).
// Поэтому вода в браузере и в движке одна. Держите запись, понятную обоим языкам, как в SummonMath.hlsl:
// числа с точкой, без приведения типов, без static const, без fmod и atan2.
// Только картинка: уровень воды, брод и метки считает ядро. Числа — data/look.json → water.
#ifndef OPENFW_WATER_MATH_INCLUDED
#define OPENFW_WATER_MATH_INCLUDED

// ---------- шум ----------

float WtHash(float2 p)
{
    float3 q = frac(float3(p.x, p.y, p.x) * 0.1031);
    q += dot(q, float3(q.y, q.z, q.x) + 33.33);
    return frac((q.x + q.y) * q.z);
}

// Плавный шум: x — значение 0..1, yz — его наклон по x и z (для нормали не нужны соседние точки).
float3 WtNoise(float2 p)
{
    float2 i = floor(p);
    float2 f = p - i;
    float2 u = f * f * (3.0 - 2.0 * f);
    float2 du = 6.0 * f * (1.0 - f);
    float a = WtHash(i);
    float b = WtHash(i + float2(1.0, 0.0));
    float c = WtHash(i + float2(0.0, 1.0));
    float d = WtHash(i + float2(1.0, 1.0));
    float k = a - b - c + d;
    float v = a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y;
    return float3(v, du.x * (b - a + k * u.y), du.y * (c - a + k * u.x));
}

// ---------- карта течения (src/world/water-look.ts) ----------

// rg — течение (направление × скорость 0..1), b — бурление (выше 0.5) или болотная муть (ниже), a — метры до берега (−8..8).
float2 WtFlow(float4 map)
{
    float2 f = map.xy * 2.0 - 1.00392;
    return f * step(0.02, dot(f, f) * 50.0);
}
float WtChurn(float4 map) { return saturate(map.z * 2.0 - 1.02); }
float WtMurk(float4 map) { return saturate(0.98 - map.z * 2.0); }
float WtShore(float4 map) { return map.w * 16.0 - 8.0; }

// ---------- рябь ----------

// Наклон глади одним набором волн: крупная, поперёк неё средняя, мелкая. fine — доля мелкой (вдали её нет, иначе рябит).
float2 WtWaves(float2 p, float t, float fine)
{
    float2 q = float2(p.x * 0.80 - p.y * 0.60, p.x * 0.60 + p.y * 0.80);
    float3 a = WtNoise(p + float2(t * 0.35, t * 0.21));
    float3 b = WtNoise(q * 1.9 - float2(t * 0.42, t * 0.30) + a.x * 0.6);
    float2 s = a.yz + float2(b.y * 0.80 + b.z * 0.60, b.z * 0.80 - b.y * 0.60) * 0.75;
    if (fine > 0.01)
    {
        float3 c = WtNoise(p * 4.3 + float2(-t * 0.8, t * 0.9) + b.x);
        s += c.yz * 0.45 * fine;
    }
    return s;
}

// Рябь, которую несёт течение. Картинка сдвигается вниз по реке, но не тянется бесконечно: два слоя со сдвигом
// в полпериода по очереди начинают путь сначала, пока другой виден. size — м, speed — множитель времени.
float2 WtRipple(float2 p, float2 flow, float t, float size, float speed, float fine)
{
    float2 q = p / size;
    float time = t * speed;
    if (dot(flow, flow) < 0.0004) return WtWaves(q, time, fine);
    float k = time * 0.45;
    float a = frac(k);
    float b = frac(k + 0.5);
    float2 go = flow * 3.2;
    float2 sa = WtWaves(q - go * (a - 0.5) + floor(k) * 7.3, time * 0.6, fine);
    float2 sb = WtWaves(q - go * (b - 0.5) + floor(k + 0.5) * 7.3 + 31.7, time * 0.6, fine);
    return lerp(sa, sb, abs(a * 2.0 - 1.0));
}

// Сила ряби: у самого берега вода спокойнее, на бурной и быстрой — сильнее; вдали рябь сливается.
float WtPower(float strength, float depth, float churn, float speed, float away)
{
    return strength * (0.45 + 0.55 * smoothstep(0.0, 1.2, depth)) * (1.0 + churn * 1.2 + speed * 0.9) / (1.0 + away * 0.012);
}

// Гребни к солнцу чуть светлее — рябь видна и там, где отражать нечего. toSun — направление на солнце сверху.
float WtCrest(float2 slope, float2 toSun)
{
    return 1.0 + 0.9 * clamp(-dot(slope, toSun), -0.25, 0.35);
}

// ---------- глубина ----------

// Насколько вода уже «глубокая», 0..1: быстро у берега, медленно к середине.
float WtDeep(float depth, float deepAt)
{
    float k = saturate(depth / deepAt);
    return 1.0 - (1.0 - k) * (1.0 - k);
}

// Насколько толща закрывает дно, 0..1: до clear метров вода прозрачна, с deepAt дна не видно.
float WtVeil(float depth, float clear, float deepAt)
{
    return smoothstep(clear, deepAt, depth);
}

// Толща красит дно раньше, чем закрывает его: бирюза видна уже по колено.
float3 WtTint(float3 shallow, float depth)
{
    return lerp(float3(1.0, 1.0, 1.0), shallow, smoothstep(0.0, 0.9, depth) * 0.66);
}

// Кромка: вода то набегает на песок, то отходит. edge — м глубины.
float WtEdge(float2 p, float t, float depth, float edge)
{
    return smoothstep(0.0, max(edge, 0.001), depth - 0.05 * WtNoise(p * 2.3 + float2(t * 0.25, -t * 0.2)).x);
}

// ---------- дно ----------

// Один слой камешков: в клетке size м — не больше одного, округлого, со светлым боком. x — есть камень, y — тон 0..1.
float2 WtStones(float2 p, float size, float amount, float seed)
{
    float2 q = p / size;
    float2 i = floor(q);
    float r = WtHash(i + seed);
    float s = WtHash(i + seed + 13.7);
    float2 d = q - i - 0.5 - (float2(s, WtHash(i + seed + 29.1)) - 0.5) * 0.36;
    float turn = r * 6.2831;
    d = float2(d.x * cos(turn) - d.y * sin(turn), d.x * sin(turn) + d.y * cos(turn));
    float radius = 0.16 + 0.15 * s;
    float len = length(d * float2(1.0, 1.25 + 0.5 * r)) / radius;
    // Свет сверху-слева, как мазок: светлая макушка со сдвигом и тёмный низ.
    float2 top = float2(-0.45 * cos(turn) + 0.45 * sin(turn), -0.45 * sin(turn) - 0.45 * cos(turn));
    float lit = 1.0 - smoothstep(0.35, 1.15, length(d / radius - top));
    float tone = 0.22 + 0.40 * WtHash(i + seed + 41.3) + 0.45 * lit;
    return float2((1.0 - smoothstep(0.90, 1.0, len)) * step(WtHash(i + seed + 57.9), amount), saturate(tone));
}

// Дно «кистью»: песок с пологими волнами, россыпи гальки, редкие крупные камни, пятна водорослей.
// Рисуется на самой земле (не на глади), поэтому под разным углом лежит там, где надо. shore — метры до берега (минус — суша);
// fine — 1 вблизи, 0 вдали: там остаются только крупные пятна.
float3 WtBottom(float2 p, float shore, float murk, float fine, float3 sandLight, float3 sandDark, float3 stoneLight, float3 stoneDark, float3 weedLight, float3 weedDark)
{
    float big = WtNoise(p * 0.21 + 3.3).x;
    float mid = WtNoise(p * 0.74 + 8.1).x;
    float ripple = 0.5 + 0.5 * sin((p.x * 0.55 + p.y * 0.84) * 5.2 + mid * 6.0 + big * 5.0);
    float3 col = lerp(sandDark, sandLight, saturate(0.25 + 0.55 * mid + 0.30 * ripple * fine));

    // Водоросли: дальше от берега, пятнами, со светлыми кончиками.
    float leaf = WtNoise(p * float2(5.5, 2.4) + mid * 2.0).x;
    float weed = smoothstep(0.54, 0.62, WtNoise(p * 0.42 + 21.7).x * 0.75 + leaf * 0.25) * smoothstep(1.0, 2.2, shore);
    col = lerp(col, lerp(weedDark, weedLight, smoothstep(0.35, 0.75, leaf)), weed * 0.9);

    // Галька гуще пятнами, у самой кромки — полосой.
    float heap = saturate(smoothstep(0.50, 0.74, big) + 0.50 * smoothstep(0.42, 0.62, mid) * (1.0 - smoothstep(0.0, 1.4, abs(shore - 0.3))));
    float2 a = WtStones(p, 0.34, heap * 0.85, 2.0) * float2(fine, 1.0);
    float2 b = WtStones(float2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8), 0.62, 0.03 + heap * 0.55, 71.0);
    float2 c = WtStones(float2(p.x * 0.6 + p.y * 0.8, p.y * 0.6 - p.x * 0.8), 1.7, 0.13 + heap * 0.25, 143.0);
    col = lerp(col, lerp(stoneDark, stoneLight, a.y), a.x);
    col = lerp(col, lerp(stoneDark, stoneLight, b.y), b.x * (0.4 + 0.6 * fine));
    col = lerp(col, lerp(stoneDark, stoneLight, c.y), c.x);
    // На болоте — ил и тина вместо чистого песка.
    col = lerp(col, lerp(weedDark, weedLight, 0.25 + 0.5 * mid) * 0.9, murk * 0.72);
    // Мокрая полоса у воды темнее сухого берега.
    return col * lerp(1.0, 0.84, smoothstep(-0.9, -0.2, shore));
}

// Где земля становится дном: рваная граница чуть выше кромки воды. На обрыве (up — насколько земля смотрит вверх) песка нет.
float WtBank(float2 p, float shore, float up)
{
    return smoothstep(0.70, 0.84, up) * smoothstep(-1.1, -0.55, shore + (WtNoise(p * 1.3 + 5.5).x - 0.5) * 0.8);
}

// Солнечная сетка на дне: светлые прожилки там, где два слоя шума сходятся. Видна на мелководье.
float WtCaustics(float2 p, float t)
{
    float3 w = WtNoise(p * 0.55 + t * 0.16);
    float2 q = p + w.yz * 0.55;
    float a = abs(WtNoise(q * 1.25 + float2(t * 0.32, -t * 0.21)).x - 0.5);
    float b = abs(WtNoise(float2(q.y, -q.x) * 1.45 + float2(-t * 0.26, t * 0.34) + 9.2).x - 0.5);
    float net = 1.0 - saturate(min(a, b) * 11.0);
    return net * net;
}

// Где эта сетка видна: на мелком чистом дне и недалеко.
float WtNet(float2 p, float t, float depth, float murk, float fine)
{
    if (fine < 0.02 || depth > 2.2) return 0.0;
    return WtCaustics(p, t) * fine * smoothstep(0.05, 0.35, depth) * (1.0 - smoothstep(0.7, 2.2, depth)) * (1.0 - murk);
}

// ---------- пена ----------

// Пена у берега: рваная кромка и тонкие линии, которые набегают на берег и тают. shore — метры до берега.
float WtShoreFoam(float2 p, float shore, float t, float width, float calm)
{
    float n = WtNoise(p * 1.1 + float2(t * 0.22, -t * 0.17)).x;
    float m = WtNoise(p * 3.1 - float2(t * 0.30, t * 0.12)).x;
    // Кружево: рваный край и со стороны воды, и со стороны земли, а местами пены нет вовсе.
    float edge = width * (2.2 * n + 0.9 * m - 0.80);
    float inner = width * (0.9 * m - 0.30);
    float foam = (1.0 - smoothstep(edge - 0.03, edge + 0.01, shore)) * smoothstep(inner - 0.03, inner + 0.01, shore) * step(0.0, edge);
    // Пузыри: в самой полосе — дырочки.
    foam *= smoothstep(0.24, 0.34, WtNoise(p * 7.3 + float2(-t * 0.2, t * 0.16)).x);
    float k = t * 0.11 + WtNoise(p * 0.07).x * 2.0;
    float run = frac(k);
    float line0 = lerp(width * 5.5, width * 0.8, run) + (n - 0.5) * width * 1.2;
    float thick = width * 0.22 * run * (0.4 + m);
    float band = 1.0 - smoothstep(thick * 0.6, thick + 0.02, abs(shore - line0));
    float seen = smoothstep(0.05, 0.35, run) * (1.0 - smoothstep(0.80, 1.0, run)) * smoothstep(0.30, 0.55, WtNoise(p * 0.23 + 4.1).x);
    return max(foam, band * seen * calm * 0.75);
}

// Хлопья, размазанные вдоль течения dir: среднее по короткому отрезку.
float WtFlakes(float2 p, float2 dir)
{
    float n = WtNoise(p * 1.5).x + WtNoise((p + dir * 0.45) * 1.5).x + WtNoise((p - dir * 0.45) * 1.5).x + WtNoise((p + dir * 0.9) * 1.5).x;
    return n * 0.25 * 0.72 + WtNoise(p * 4.1).x * 0.28;
}

// Пена бурной воды: хлопья под водопадом и на перекатах, их несёт течение (два слоя по очереди, как рябь). churn 0..1.
float WtChurnFoam(float2 p, float2 flow, float churn, float t)
{
    if (churn < 0.01) return 0.0;
    float len = max(length(flow), 0.001);
    float2 dir = flow / len * saturate(len * 3.0);
    float2 go = flow * 3.4 + float2(0.25, 0.35);
    float k = t * 0.40;
    float a = frac(k);
    float b = frac(k + 0.5);
    float na = WtFlakes(p - go * (a - 0.5) + floor(k) * 3.7, dir);
    float nb = WtFlakes(p - go * (b - 0.5) + floor(k + 0.5) * 3.7 + 17.3, dir);
    float n = lerp(na, nb, abs(a * 2.0 - 1.0));
    float cut = 0.75 - churn * 0.34;
    return smoothstep(cut, cut + 0.05, n) * saturate(churn * 2.5);
}

// ---------- водопад ----------

// Падающая вода поверх картинки струй. a и b — две выборки картинки (вторая реже и быстрее), p — место на полотне:
// x поперёк (1 = 4.6 м), y вниз (1 = 8 м); tint — цвет воды у берега. Струи бегут с разной скоростью, поэтому не выглядят лентой.
float4 WtFall(float4 a, float4 b, float2 p, float t, float3 tint)
{
    float n = WtNoise(float2(p.x * 7.0, p.y * 3.4 - t * 2.1)).x;
    float m = WtNoise(float2(p.x * 19.0 + n * 1.5, p.y * 7.0 - t * 3.3)).x;
    float white = smoothstep(0.50, 0.74, n * 0.55 + m * 0.45);
    float3 col = lerp(a.xyz, b.xyz, 0.45);
    col = lerp(col * lerp(float3(1.0, 1.0, 1.0), tint, 0.35), float3(1.0, 1.0, 1.0), white * 0.72);
    float thin = 0.62 + 0.38 * max(white, smoothstep(0.35, 0.65, n));
    return float4(col, saturate(max(a.w, b.w * 0.8) * thin));
}

// Кольцо пены вокруг камня, сваи или героя в воде: xy — место, z — радиус, м (0 — нет).
float WtRing(float2 p, float3 stone, float t, float width)
{
    if (stone.z <= 0.0) return 0.0;
    float d = length(p - stone.xy) - stone.z;
    float n = WtNoise(p * 2.6 + float2(t * 0.4, -t * 0.3)).x;
    float edge = width * (0.5 + n);
    float close = 1.0 - smoothstep(edge * 0.7, edge, d);
    float run = frac(t * 0.55 + stone.x * 0.37);
    float ring = 1.0 - smoothstep(0.02, 0.05, abs(d - run * 1.1));
    return max(close, ring * (1.0 - run) * 0.55 * step(0.35, n));
}

// ---------- свет ----------

// Блёстки солнца: редкие «звёздочки» в клетках сетки, которые вспыхивают, пока рябь под ними смотрит на солнце.
// lobe — 0..1, насколько здесь место для блика. Клетка растёт с расстоянием — вдали блёстки не рябят.
float WtSparkle(float2 p, float t, float lobe, float away)
{
    if (lobe < 0.02) return 0.0;
    float cell = 0.45 * exp2(floor(log2(max(away, 8.0) / 8.0)));
    float2 q = p / cell;
    float2 i = floor(q);
    float2 f = q - i - 0.5;
    float r = WtHash(i + 3.7);
    float2 o = float2(WtHash(i + 11.3), WtHash(i + 27.9)) * 0.5 - 0.25;
    float2 d = abs(f - o);
    float blink = saturate(sin(t * (1.6 + 2.2 * r) + r * 40.0) * 1.6 - 0.6);
    float size = 0.08 + 0.17 * r;
    float star = saturate(1.0 - (d.x + d.y) / size) + 0.8 * saturate(1.0 - max(d.x, d.y) / (size * 1.5)) * saturate(1.0 - min(d.x, d.y) * 22.0);
    return star * blink * step(1.0 - lobe * 0.75, WtHash(i + 51.1));
}

// Доля отражения. Над мелким дном её меньше, чем в жизни: иначе с берега видно одно небо.
float WtFresnel(float ndv, float base, float power, float depth)
{
    float f = base + (1.0 - base) * pow(1.0 - saturate(ndv), power);
    return f * lerp(0.45, 1.0, smoothstep(0.2, 2.2, depth));
}

// Вода целиком. through — что видно сквозь гладь (дно и всё под водой), mirror — отражение, body — цвет толщи уже со светом,
//   veil — насколько толща закрывает дно, fres — доля отражения, sun — цвет солнца × свет, net — сетка на дне,
//   glow — широкий мягкий блик, spark — блёстки, foam и foamColor — пена.
float3 WtCompose(float3 through, float3 mirror, float3 body, float3 tint, float veil, float fres, float3 sun, float net, float glow, float spark, float foam, float3 foamColor)
{
    float3 col = through * lerp(float3(1.0, 1.0, 1.0), tint, saturate(veil)) * (1.0 + net * sun);
    col = lerp(col, body, veil);
    col = lerp(col, mirror, fres);
    col += sun * glow;
    col = lerp(col, foamColor, foam);
    return col + sun * spark * (1.0 - foam);
}

#endif
