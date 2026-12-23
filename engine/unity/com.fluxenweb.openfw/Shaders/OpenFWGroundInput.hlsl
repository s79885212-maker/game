// Земля вблизи: текстуры и поля материала. Подключается до CBUFFER шейдера, сами формулы (OpenFWGround.hlsl) — после него.
// Числа — data/ground.json, их кладёт в материалы импорт (Editor/GroundDetail.cs).
#ifndef OPENFW_GROUND_INPUT_INCLUDED
#define OPENFW_GROUND_INPUT_INCLUDED

#include "OpenFWToon.hlsl"

// Рисунки слоёв стопкой: наклон (r, g), тон (b), высота (a). Шум — четыре канала мягких пятен. Числа слоёв — таблицей:
// строка — слой, шесть точек по четыре числа (GroundDetail.Table). Все — линейные.
TEXTURE2D_ARRAY(_GroundLayers); SAMPLER(sampler_GroundLayers);
TEXTURE2D(_GroundNoise); SAMPLER(sampler_GroundNoise);
TEXTURE2D(_GroundTable);

// Поля материала — внутрь CBUFFER каждого шейдера (одинаково во всех проходах, иначе SRP Batcher отключится).
#define OPENFW_GROUND_FIELDS \
    float4 _DetailRelief;  /* наклон, свет, тень; w — рисунок включён */ \
    float4 _GroundBlend;   /* граница: рваность м, ширина; докуда виден объём м; докуда живая трава м */ \
    half4 _ReliefShadow; half4 _GroundSky;

#endif
