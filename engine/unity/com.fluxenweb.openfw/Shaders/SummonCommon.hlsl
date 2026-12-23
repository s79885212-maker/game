// Общее для шейдеров призванных существ: вершины, свет, отражение неба, состояние существа.
// Свет — обычный PBR (как на концептах), а не ступенька долины: существо из камня, огня и воды должно светиться и блестеть.
#ifndef OPENFW_SUMMON_COMMON_INCLUDED
#define OPENFW_SUMMON_COMMON_INCLUDED

#include "OpenFWToon.hlsl"
#include "SummonMath.hlsl"

// Отражение неба и долины вокруг существ — своя карта (Runtime/Game/SummonSky.cs), одна на всех.
TEXTURECUBE(_OpenFWSummonSky); SAMPLER(sampler_OpenFWSummonSky);
float4 _OpenFWSummonSkyOn; // x — 1, когда карта снята; y — число мип-уровней

struct SummonAttributes
{
    float4 positionOS : POSITION;
    float3 normalOS : NORMAL;
    float4 tangentOS : TANGENT;
    float2 uv : TEXCOORD0;
    float2 loose : TEXCOORD1; // x — расстояние до коры, м (tools/models/summon-sway.ts); у остальных моделей 0
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

struct SummonVaryings
{
    float4 positionCS : SV_POSITION;
    float3 positionWS : TEXCOORD0;
    float3 normalWS : TEXCOORD1;
    float4 tangentWS : TEXCOORD2;
    float2 uv : TEXCOORD3;
    float3 local : TEXCOORD4; // место относительно точки опоры существа, м — для шума и появления
    float fog : TEXCOORD5;
};

SummonVaryings SummonVertex(SummonAttributes v, float3 positionWS, float3 origin)
{
    SummonVaryings o;
    o.positionWS = positionWS;
    o.positionCS = TransformWorldToHClip(positionWS);
    o.normalWS = TransformObjectToWorldNormal(v.normalOS);
    o.tangentWS = float4(TransformObjectToWorldDir(v.tangentOS.xyz), v.tangentOS.w * GetOddNegativeScale());
    o.uv = v.uv;
    o.local = positionWS - origin;
    o.fog = ComputeFogFactor(o.positionCS.z);
    return o;
}

float3 SummonNormal(SummonVaryings i, float3 normalTS, bool front)
{
    float3 n = normalize(i.normalWS);
    float3 t = normalize(i.tangentWS.xyz + n * 0.0001);
    float3 b = cross(n, t) * i.tangentWS.w;
    float3 r = normalize(t * normalTS.x + b * normalTS.y + n * normalTS.z);
    return front ? r : -r;
}

// Отражение: своя карта неба, а пока её нет — рассеянный свет неба.
half3 SummonReflection(float3 dir, float rough)
{
    half3 soft = max(SampleSH(dir), 0.0);
    half3 sharp = SAMPLE_TEXTURECUBE_LOD(_OpenFWSummonSky, sampler_OpenFWSummonSky, dir, rough * _OpenFWSummonSkyOn.y).rgb;
    return lerp(soft, sharp, _OpenFWSummonSkyOn.x);
}

InputData SummonInput(SummonVaryings i, float3 normalWS, float3 viewWS)
{
    InputData d = (InputData)0;
    d.positionWS = i.positionWS;
    d.positionCS = i.positionCS;
    d.normalWS = normalWS;
    d.viewDirectionWS = viewWS;
    d.shadowCoord = TransformWorldToShadowCoord(i.positionWS);
    d.fogCoord = i.fog;
    d.bakedGI = SampleSH(normalWS);
    d.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);
    d.shadowMask = half4(1, 1, 1, 1);
    return d;
}

#endif
