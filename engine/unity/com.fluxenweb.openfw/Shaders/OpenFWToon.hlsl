// Общее для шейдеров долины: свет «ступенькой» (cel-shading) и шум.
// Числа приходят из data/look.json: импорт кладёт их в ValleyLook, а тот — в глобальные свойства шейдеров.
#ifndef OPENFW_TOON_INCLUDED
#define OPENFW_TOON_INCLUDED

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

// Глобальные свойства (ValleyLook.Apply).
half4 _OpenFWToonLight;    // цвет освещённой стороны
half4 _OpenFWToonShadow;   // цвет, на который умножается тень (холодный)
float4 _OpenFWToonRamp;    // x — порог света по N·L, y — мягкость границы, z — доля света неба
half4 _OpenFWToonRim;      // rgb — цвет каймы, a — сила
float4 _OpenFWToonRimPower;// x — степень (тоньше при большей)
float4 _OpenFWDay;         // время суток (DayNight): x — сила света и теней 0..1, y — 1/x для цвета солнца, z — свечение, w — звёзды
float4 _OpenFWWind;        // x — сила (м), y — скорость, z — размер порыва (м)

// ---------- Шум: детерминированный, без текстур ----------

float OpenFWHash(float2 p)
{
    p = frac(p * float2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return frac(p.x * p.y);
}

float OpenFWNoise(float2 p)
{
    float2 i = floor(p);
    float2 f = frac(p);
    float a = OpenFWHash(i);
    float b = OpenFWHash(i + float2(1, 0));
    float c = OpenFWHash(i + float2(0, 1));
    float d = OpenFWHash(i + float2(1, 1));
    float2 u = f * f * (3.0 - 2.0 * f);
    return lerp(lerp(a, b, u.x), lerp(c, d, u.x), u.y);
}

// Три октавы: пятна «кистью» — крупное с мелкими краями. 0..1.
float OpenFWFbm(float2 p)
{
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++)
    {
        v += a * OpenFWNoise(p);
        p = p * 2.03 + 17.1;
        a *= 0.5;
    }
    return v / 0.875;
}

// ---------- Карты по узлам сетки ----------

// uv для «чёткого» чтения карты res×res: внутри текселя — ровный цвет, переход — узкой мягкой полосой.
// Так границы поверхностей не размыты, как при обычной билинейной фильтрации, и без лесенки.
float2 OpenFWCrispUV(float2 uv, float res)
{
    float2 t = uv * res - 0.5;
    float2 i = floor(t);
    float2 f = smoothstep(0.25, 0.75, frac(t));
    return (i + f + 0.5) / res;
}

// ---------- Скала ----------

// Скала «кистью»: крупные неровные пятна двух тонов, вытянутые по горизонтали (слои породы),
// и мох на уступах (где склон положе). strata — высота пятна, м.
half3 OpenFWRock(float3 positionWS, float3 normalWS, half3 lightTone, half3 darkTone, half3 moss, float strata)
{
    float2 q = float2((positionWS.x + positionWS.z) / (strata * 4.0), positionWS.y / strata);
    float n = OpenFWFbm(q + OpenFWNoise(positionWS.xz / 13.0) * 1.5);
    half3 col = lerp(darkTone, lightTone, smoothstep(0.3, 0.7, n));
    float ledge = smoothstep(0.5, 0.72, normalWS.y) * step(0.45, OpenFWNoise(positionWS.xz / 4.0));
    return lerp(col, moss, ledge);
}

// ---------- Свет ступенькой ----------

// Доля света 0..1: чёткая граница по N·L и по тени от солнца, мягкость — _OpenFWToonRamp.y.
half OpenFWLitAmount(float3 normalWS, float3 positionWS, out Light light)
{
    float4 shadowCoord = TransformWorldToShadowCoord(positionWS);
    light = GetMainLight(shadowCoord);
    half soft = max(_OpenFWToonRamp.y, 0.001);
    half byAngle = smoothstep(_OpenFWToonRamp.x - soft, _OpenFWToonRamp.x + soft, dot(normalWS, light.direction));
    half byShadow = smoothstep(0.5 - soft, 0.5 + soft, light.shadowAttenuation);
    return byAngle * byShadow;
}

// Свет ламп рядом (огонь и лава призванных существ, фонари) — мягкий, без ступеньки. Работает и со списком ламп на объект,
// и с Forward+ (кластеры): URP сам раскрывает LIGHT_LOOP. Без ключей ламп в проходе — ноль.
half3 OpenFWLamps(float3 positionWS, float3 normalWS)
{
    half3 sum = half3(0, 0, 0);
#if defined(_ADDITIONAL_LIGHTS) || defined(_CLUSTER_LIGHT_LOOP) || defined(_FORWARD_PLUS)
    InputData inputData = (InputData)0;
    inputData.positionWS = positionWS;
    inputData.normalizedScreenSpaceUV = ComputeNormalizedDeviceCoordinates(positionWS, UNITY_MATRIX_VP);
    uint lampCount = GetAdditionalLightsCount();
    LIGHT_LOOP_BEGIN(lampCount)
        Light lamp = GetAdditionalLight(lightIndex, positionWS);
        half facing = saturate(dot(normalWS, lamp.direction) * 0.75 + 0.25);
        sum += lamp.color * (lamp.distanceAttenuation * facing);
    LIGHT_LOOP_END
#endif
    return sum;
}

// Цвет поверхности albedo под солнцем: свет — тёплый, тень — холодная, плюс небо и кайма по краю.
half3 OpenFWToonShade(half3 albedo, float3 normalWS, float3 positionWS, half rimMask)
{
    Light light;
    half lit = OpenFWLitAmount(normalWS, positionWS, light);
    // У горизонта солнце сменяется луной: x гасит ступеньку, а цвет света (он уже ослаблен в x раз) возвращается к полному.
    lit *= _OpenFWDay.x;
    half3 sun = light.color * _OpenFWDay.y * _OpenFWToonLight.rgb;
    half3 shade = lerp(_OpenFWToonShadow.rgb, sun, lit);
    half3 sky = SampleSH(normalWS) * _OpenFWToonRamp.z;
    half3 col = albedo * (shade + sky + OpenFWLamps(positionWS, normalWS));

    float3 viewDir = normalize(GetWorldSpaceViewDir(positionWS));
    half rim = pow(1.0 - saturate(dot(normalWS, viewDir)), max(_OpenFWToonRimPower.x, 0.5));
    col += _OpenFWToonRim.rgb * (_OpenFWToonRim.a * rim * lit * rimMask);
    return col;
}

// ---------- Тень от объекта для проходов ShadowCaster ----------

float3 _LightDirection;
float3 _LightPosition;

float4 OpenFWShadowPosition(float3 positionWS, float3 normalWS)
{
#if _CASTING_PUNCTUAL_LIGHT_SHADOW
    float3 lightDir = normalize(_LightPosition - positionWS);
#else
    float3 lightDir = _LightDirection;
#endif
    float4 positionCS = TransformWorldToHClip(ApplyShadowBias(positionWS, normalWS, lightDir));
#if UNITY_REVERSED_Z
    positionCS.z = min(positionCS.z, UNITY_NEAR_CLIP_VALUE);
#else
    positionCS.z = max(positionCS.z, UNITY_NEAR_CLIP_VALUE);
#endif
    return positionCS;
}

#endif
