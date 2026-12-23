// Математика вида призванных существ: шум, пульс, пламя, течение лавы, вода и лёд, появление.
// Только чистые функции без текстур и без Unity: этот же файл читает WebGL (float3 → vec3, lerp → mix), поэтому формулы
// можно посмотреть в браузере на тех же моделях. Числа — из data/summons.json через материалы (Editor/SummonBuilder.cs).
// Держите запись, понятную обоим языкам: числа с точкой, без приведения типов и без static const.
#ifndef OPENFW_SUMMON_MATH_INCLUDED
#define OPENFW_SUMMON_MATH_INCLUDED

// ---------- шум ----------

float SmHash(float3 p)
{
    p = frac(p * 0.3183099 + float3(0.11, 0.17, 0.13));
    p *= 17.0;
    return frac(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// Плавный шум 0..1.
float SmNoise(float3 p)
{
    float3 i = floor(p);
    float3 f = frac(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = lerp(SmHash(i), SmHash(i + float3(1.0, 0.0, 0.0)), f.x);
    float b = lerp(SmHash(i + float3(0.0, 1.0, 0.0)), SmHash(i + float3(1.0, 1.0, 0.0)), f.x);
    float c = lerp(SmHash(i + float3(0.0, 0.0, 1.0)), SmHash(i + float3(1.0, 0.0, 1.0)), f.x);
    float d = lerp(SmHash(i + float3(0.0, 1.0, 1.0)), SmHash(i + float3(1.0, 1.0, 1.0)), f.x);
    return lerp(lerp(a, b, f.y), lerp(c, d, f.y), f.z);
}

// Две октавы: крупное с мелким краем, 0..1.
float SmFbm(float3 p)
{
    return SmNoise(p) * 0.65 + SmNoise(p * 2.17 + float3(5.2, 1.3, 8.1)) * 0.35;
}

// ---------- свечение ----------

// Медленный пульс: 1 − depth … 1. seed — чтобы соседи не мигали в такт.
float SmPulse(float t, float speed, float depth, float seed)
{
    return 1.0 - depth * (0.5 + 0.5 * sin(t * speed + seed * 6.2831));
}

// Жар по краю силуэта: в центре center (горячее), у края edge (темнее и краснее).
float3 SmHeat(float ndv, float3 center, float3 edge, float power)
{
    return lerp(edge, center, pow(saturate(ndv), max(power, 0.01)));
}

float SmFresnel(float ndv, float power)
{
    return pow(1.0 - saturate(ndv), max(power, 0.01));
}

// ---------- древень ----------

// Руны-вены: яркая волна бежит вверх по высоте y (мировой, м). То же правило — SummonLightLook.Beat.
float SmRunes(float y, float t, float middle, float swing, float perMetre, float speed)
{
    return middle + swing * sin(y * perMetre - t * speed);
}

// Покачивание листвы: loose — расстояние вершины до коры, м; с reach — в полную силу. Соседние листья и лоза, на которой
// они сидят, сдвигаются одинаково: шум берётся по месту, а не по листу.
float3 SmSway(float3 p, float t, float loose, float amount, float speed, float size, float reach)
{
    float3 q = p / max(size, 0.001) + float3(t * speed, t * speed * 0.37, t * speed * 0.61);
    float3 n = float3(SmNoise(q), SmNoise(q + float3(17.3, 5.1, 9.7)), SmNoise(q + float3(41.1, 23.7, 3.9))) - 0.5;
    return n * float3(2.0, 1.2, 2.0) * amount * smoothstep(0.0, max(reach, 0.001), loose);
}

// Сколько солнца проходит сквозь лист, освещённый с обратной стороны; против света — ярче.
float SmThrough(float3 n, float3 view, float3 light)
{
    float toward = saturate(-dot(view, light));
    return saturate(-dot(n, light)) * (0.4 + 0.6 * toward * toward * toward);
}

// ---------- лава и пламя ----------

// Сдвиг развёртки бегущим шумом. p — место на существе в метрах (по нему нет швов развёртки).
float2 SmFlowOffset(float3 p, float t, float size, float speed, float amount)
{
    float3 q = p / max(size, 0.001) + float3(0.0, t * speed, 0.0);
    return (float2(SmNoise(q), SmNoise(q + float3(31.7, 12.9, 4.3))) - 0.5) * amount;
}

// Яркие и остывшие полосы, которые ползут вниз по телу: 1 − depth … 1 + depth.
float SmFlowGlow(float3 p, float t, float size, float speed, float depth)
{
    float n = SmFbm(float3(p.x, p.y * 0.6 + t * speed, p.z) / max(size, 0.001));
    return 1.0 + depth * (smoothstep(0.25, 0.75, n) * 2.0 - 1.0);
}

// Насколько язык пламени сдвинут в вершине: tip — 0 у корня, 1 на кончике.
float3 SmFlameLift(float3 p, float t, float tip, float height, float speed)
{
    float k = tip * tip * height;
    float up = SmNoise(float3(p.xz * 3.0, p.y * 1.5 - t * speed));
    float side = SmNoise(float3(p.zx * 2.6 + 9.1, p.y * 2.2 - t * speed * 1.3)) - 0.5;
    float back = SmNoise(float3(p.xz * 2.4 + 4.7, p.y * 2.0 - t * speed * 1.1)) - 0.5;
    return float3(side * 1.2, up, back * 1.2) * k;
}

// Рваный край пламени: альфа текстуры минус шум, бегущий вверх; сильнее там, где язык и так тонкий.
float SmFlameAlpha(float a, float3 p, float t, float speed)
{
    float n = SmFbm(float3(p.x * 7.0, p.y * 4.0 - t * speed * 2.0, p.z * 7.0));
    return saturate(a * 1.25 - n * (1.0 - a) * 0.9);
}

// ---------- вода и лёд ----------

// Рябь: наклон нормали двумя слоями шума, бегущими в разные стороны.
float3 SmRipple(float3 n, float3 p, float t, float size, float speed, float strength)
{
    float3 q = p / max(size, 0.001);
    float3 a = q + float3(t * speed * 0.35, t * speed, 0.0);
    float3 b = q * 1.63 - float3(0.0, t * speed * 0.7, t * speed * 0.45);
    float3 d = float3(SmNoise(a) + SmNoise(b), SmNoise(a + 17.3) + SmNoise(b + 5.9), SmNoise(a + 41.1) + SmNoise(b + 23.7)) - 1.0;
    return normalize(n + d * strength);
}

// Мягкая волна поверхности, −1..1.
float SmWave(float3 p, float t, float speed)
{
    return sin(p.y * 7.0 - t * speed) * 0.6 + sin(p.x * 9.0 + p.z * 8.0 + t * speed * 0.7) * 0.4;
}

// Стекло: scene — что видно сквозь тело (уже преломлённое), env — отражение неба.
//   deep — цвет толщи, body — цвет карты, density — насколько толща красит, milk — доля своего цвета (муть).
float3 SmGlass(float3 scene, float3 env, float3 deep, float3 body, float3 edge, float3 light, float ndv, float fres, float density, float milk, float mirror)
{
    float thick = saturate(ndv) * density;
    float3 through = scene * lerp(float3(1.0, 1.0, 1.0), deep, saturate(thick));
    through = lerp(through, body * light, saturate(milk * (0.35 + 0.65 * thick)));
    return lerp(through, env * mirror + edge * light, saturate(fres));
}

// ---------- появление и исчезание ----------

// Сколько осталось до проявления точки: < 0 — ещё не видна. appear 0 → 1; h — высота в долях роста.
// Проявляется снизу вверх рваной границей.
float SmAppear(float3 p, float h, float appear)
{
    float n = SmFbm(p * 5.0);
    return appear * 1.6 - (n * 0.6 + saturate(h)) - 0.001 + step(0.999, appear) * 2.0;
}

// Раскалённая (или морозная) кромка по границе проявления, 0..1.
float SmAppearEdge(float left)
{
    return 1.0 - smoothstep(0.0, 0.16, left);
}

#endif
