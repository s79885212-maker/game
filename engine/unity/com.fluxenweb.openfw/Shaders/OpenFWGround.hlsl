// Земля вблизи: рисунок луга и утоптанной земли, рельеф от солнца, дорога с колеями, камешками и клочьями травы.
// Те же формулы, что в src/world/ground-shade.ts (там — объяснение каждого шага) и в песочнице (web/ground-material.js).
// Числа — data/ground.json, их кладёт в материалы импорт (Editor/GroundDetail.cs).
//
// Все места — в координатах области (x — на восток, z — на юг), как в песочнице: клочья травы и камешки
// оказываются на тех же местах карты. В Unity z смотрит на север, поэтому z здесь переворачивается (OpenFWAreaPoint).
#ifndef OPENFW_GROUND_INCLUDED
#define OPENFW_GROUND_INCLUDED

#include "OpenFWToon.hlsl"

// Наклон (r, g), тон (b) и высота (a) рисунка; шум — четыре канала мягких пятен. Все — линейные, с повтором.
TEXTURE2D(_MeadowDetail); SAMPLER(sampler_MeadowDetail);
TEXTURE2D(_EarthDetail); SAMPLER(sampler_EarthDetail);
TEXTURE2D(_GroundNoise); SAMPLER(sampler_GroundNoise);

// Поля материала — внутрь CBUFFER каждого шейдера (одинаково во всех проходах, иначе SRP Batcher отключится).
#define OPENFW_GROUND_FIELDS \
    float4 _DetailTile;    /* луг, земля — м на рисунок; контраст луга и земли */ \
    float4 _DetailMacro;   /* средний план: луг, земля; z — рисунок включён */ \
    float4 _DetailRelief;  /* наклон, свет, тень */ \
    float4 _MeadowDark; float4 _MeadowLight; float4 _EarthDark; float4 _EarthLight; /* во сколько раз темнее и светлее */ \
    half4 _ReliefShadow; half4 _Stone;

// Точка и направление Unity → координаты области. rect — _GroundRect (minX, minZ, 1/размер).
float2 OpenFWAreaPoint(float3 positionWS, float4 rect)
{
    return float2(positionWS.x - rect.x, -(positionWS.z + rect.y));
}

float3 OpenFWAreaDir(float3 dirWS)
{
    return float3(dirWS.x, dirWS.y, -dirWS.z);
}

float OpenFWSlopeOf(float v)
{
    return (v * 255.0 - 128.0) / 127.0;
}

// Рисунок слоя: xy — наклон, z — тон (0 — основной цвет), w — высота. Второй экземпляр повёрнут — прячет повтор плитки.
float4 OpenFWGroundDetail(TEXTURE2D_PARAM(tex, smp), float2 p, float tile, float macro, float broad)
{
    const float2 tw = float2(0.8, 0.6);
    float big = tile * 1.31;
    float4 a = SAMPLE_TEXTURE2D(tex, smp, p / tile);
    float4 b = SAMPLE_TEXTURE2D(tex, smp, float2(p.x * tw.x - p.y * tw.y, p.x * tw.y + p.y * tw.x) / big + 0.37);
    float w = smoothstep(-0.12, 0.12, (b.w - a.w) * 0.6 + (broad - 0.5) * 2.0);
    float2 sa = float2(OpenFWSlopeOf(a.x), OpenFWSlopeOf(a.y));
    float2 sb = float2(OpenFWSlopeOf(b.x), OpenFWSlopeOf(b.y));
    sb = float2(sb.x * tw.x + sb.y * tw.y, -sb.x * tw.y + sb.y * tw.x);
    float coarse = SAMPLE_TEXTURE2D(tex, smp, (p + float2(0.31, 0.67) * tile) / (tile * 4.3)).z - 0.502;
    return float4(lerp(sa, sb, w), lerp(a.z, b.z, w) - 0.502 + coarse * macro, lerp(a.w, b.w, w));
}

float3 OpenFWGroundTint(float3 base, float tone, float contrast, float3 dark, float3 light)
{
    float k = tone * 2.0 * contrast;
    return base * lerp(float3(1, 1, 1), dark, saturate(-k)) * lerp(float3(1, 1, 1), light, saturate(k));
}

// Рельеф: к солнцу светлее, от солнца — холодная тень, мягкими ступенями. n и sun — в координатах области.
float3 OpenFWGroundRelief(float3 rgb, float2 slope, float3 n, float3 sun, float3 relief, float3 shadow)
{
    float3 v = normalize(n + float3(slope.x, 0.0, slope.y) * relief.x);
    float delta = dot(v, sun) - dot(n, sun);
    return rgb * (1.0 + smoothstep(0.02, 0.24, delta) * relief.y) * lerp(float3(1, 1, 1), shadow, smoothstep(0.02, 0.26, -delta) * relief.z);
}

// Высота в рисунке земли, с которой начинается камешек (STONE в src/world/ground-textures.ts).
float OpenFWGroundStone(float height)
{
    return smoothstep(0.63, 0.69, height);
}

#endif
