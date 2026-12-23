// Тело призванного существа: камень, лава, кристалл, бронза, глаза, огненное тело. Всё — один шейдер, разница в числах
// (data/summons.json → surfaces). PBR из карт модели; сверху — свечение, которого в glTFast нет: сила выше 1 (HDR, под Bloom),
// пульс, течение по развёртке, жар от центра к краю, блик кристалла по краю; появление — рваной кромкой снизу вверх.
Shader "OpenFW/SummonBody"
{
    Properties
    {
        [NoScaleOffset] _BaseMap ("Цвет", 2D) = "white" {}
        [NoScaleOffset] [Normal] _BumpMap ("Нормали", 2D) = "bump" {}
        [NoScaleOffset] _RoughMap ("Шероховатость", 2D) = "white" {}
        [NoScaleOffset] _GlowMap ("Свечение", 2D) = "white" {}
        _Color ("Множитель цвета", Vector) = (1, 1, 1, 1)
        _Glow ("Свечение: цвет × сила", Vector) = (0, 0, 0, 1)
        _Surface2 ("Шероховатость, металл, порог свечения", Vector) = (1, 0, 0, 0)
        _Pulse ("Пульс: скорость, глубина", Vector) = (0, 0, 0, 0)
        _Flow ("Течение: размер м, скорость, сдвиг uv, глубина", Vector) = (0.5, 0, 0, 0)
        _HeatCenter ("Жар: центр", Vector) = (1, 1, 1, 1)
        _HeatEdge ("Жар: край", Vector) = (1, 1, 1, 1)
        _HeatPower ("Жар: степень", Float) = 1
        _Gleam ("Блик по краю", Vector) = (0, 0, 0, 1)
        _GleamPower ("Блик: степень", Float) = 3
        _Runes ("Руны: середина, размах, на метр, скорость", Vector) = (1, 0, 0, 0)
        _Rage ("Руны на замахе и ударе: во сколько раз", Float) = 1
        _Fury ("Замах и удар, 0..1", Float) = 0
        _Sway ("Покачивание: м, скорость, размер м, от коры м", Vector) = (0, 0, 1, 1)
        _Through ("Просвечивание листа", Float) = 0
        _EdgeGlow ("Кромка появления", Vector) = (4, 2, 0.6, 1)
        _Origin ("Точка опоры (мир)", Vector) = (0, 0, 0, 3)
        _State ("Появление, вспышка, зерно, призрак", Vector) = (1, 0, 0, 0)
        _GhostColor ("Цвет призрака", Vector) = (0.6, 0.9, 1, 1)
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Стороны", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry+10" }
        Cull [_Cull]

        HLSLINCLUDE
        #include "SummonCommon.hlsl"
        TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
        TEXTURE2D(_BumpMap); SAMPLER(sampler_BumpMap);
        TEXTURE2D(_RoughMap); SAMPLER(sampler_RoughMap);
        TEXTURE2D(_GlowMap); SAMPLER(sampler_GlowMap);
        CBUFFER_START(UnityPerMaterial)
            half4 _Color;
            half4 _Glow;
            float4 _Surface2;
            float4 _Pulse;
            float4 _Flow;
            half4 _HeatCenter;
            half4 _HeatEdge;
            half4 _Gleam;
            half4 _EdgeGlow;
            half4 _GhostColor;
            float4 _Origin;
            float4 _State;
            float4 _Runes;
            float4 _Sway;
            float _Rage;
            float _Fury;
            float _Through;
            float _HeatPower;
            float _GleamPower;
            float _Cull;
        CBUFFER_END

        // Место вершины в мире; листва и лозы качаются — одинаково в кадре, в тени и в глубине.
        float3 SummonPlace(SummonAttributes v)
        {
            float3 p = TransformObjectToWorld(v.positionOS.xyz);
            if (_Sway.x <= 0.0) return p;
            return p + SmSway(p - _Origin.xyz, _Time.y + _State.z * 40.0, v.loose.x, _Sway.x, _Sway.y, _Sway.z, _Sway.w);
        }

        // Ещё не проявилось — не рисуем; призрак — сетка через пиксель (сквозь него видно, а сортировать нечего).
        float SummonClip(float3 local, float4 positionCS)
        {
            float left = SmAppear(local, local.y / max(_Origin.w, 0.1), _State.x);
            clip(left);
            float2 cell = floor(fmod(positionCS.xy, 2.0));
            clip(1.0 - _State.w * step(0.5, abs(cell.x - cell.y)) - 0.001);
            return left;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _CLUSTER_LIGHT_LOOP _FORWARD_PLUS
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog

            SummonVaryings Vert(SummonAttributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                return SummonVertex(v, SummonPlace(v), _Origin.xyz);
            }

            half4 Frag(SummonVaryings i, bool front : SV_IsFrontFace) : SV_Target
            {
                float left = SummonClip(i.local, i.positionCS);
                float t = _Time.y;
                float seed = _State.z;

                half3 normalTS = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, i.uv));
                float3 n = SummonNormal(i, normalTS, front);
                float3 view = normalize(GetWorldSpaceViewDir(i.positionWS));
                float ndv = saturate(dot(n, view));

                half4 base = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * _Color;
                float rough = saturate(SAMPLE_TEXTURE2D(_RoughMap, sampler_RoughMap, i.uv).g * _Surface2.x);

                // Свечение: карта читается со сдвигом (лава течёт), по телу ползут яркие и остывшие полосы.
                float2 shift = SmFlowOffset(i.local, t + seed * 40.0, _Flow.x, _Flow.y, _Flow.z);
                half3 glowMap = SAMPLE_TEXTURE2D(_GlowMap, sampler_GlowMap, i.uv + shift).rgb;
                half3 glow = glowMap * _Glow.rgb;
                glow *= SmPulse(t, _Pulse.x, _Pulse.y, seed) * SmFlowGlow(i.local, t + seed * 40.0, _Flow.x * 2.0, _Flow.y, _Flow.w);
                glow *= SmRunes(i.positionWS.y, t, _Runes.x, _Runes.y, _Runes.z, _Runes.w) * lerp(1.0, _Rage, _Fury);
                glow *= SmHeat(ndv, _HeatCenter.rgb, _HeatEdge.rgb, _HeatPower);
                glow += _Gleam.rgb * SmFresnel(ndv, _GleamPower);

                SurfaceData s = (SurfaceData)0;
                s.albedo = base.rgb;
                s.metallic = _Surface2.y;
                s.smoothness = 1.0 - rough;
                s.normalTS = normalTS;
                s.occlusion = 1.0;
                s.alpha = 1.0;
                s.emission = glow + _EdgeGlow.rgb * SmAppearEdge(left) * (1.0 - step(0.999, _State.x));
                // Призрак павшего: своего цвета почти нет, светится край.
                half3 ghost = _GhostColor.rgb * (0.15 + SmFresnel(ndv, 1.6));
                s.albedo = lerp(s.albedo, dot(s.albedo, 0.333) * _GhostColor.rgb, _State.w);
                s.emission = lerp(s.emission, ghost, _State.w * 0.8);
                s.emission += _State.y * half3(1.5, 1.4, 1.3);

                InputData d = SummonInput(i, n, view);
                half3 col = UniversalFragmentPBR(d, s).rgb;
                if (_Through > 0.0)
                {
                    Light sun = GetMainLight(d.shadowCoord);
                    col += s.albedo * sun.color * (sun.shadowAttenuation * _Through * SmThrough(n, view, sun.direction));
                }
                return half4(MixFog(col, i.fog), 1);
            }
            ENDHLSL
        }

        Pass
        {
            Name "ShadowCaster"
            Tags { "LightMode" = "ShadowCaster" }
            ZWrite On ZTest LEqual ColorMask 0
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            struct V { float4 positionCS : SV_POSITION; float3 local : TEXCOORD0; };
            V Vert(SummonAttributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                V o;
                float3 p = SummonPlace(v);
                o.positionCS = OpenFWShadowPosition(p, TransformObjectToWorldNormal(v.normalOS));
                o.local = p - _Origin.xyz;
                return o;
            }
            half4 Frag(V i) : SV_Target
            {
                SummonClip(i.local, i.positionCS);
                return 0;
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On ColorMask R
            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            struct V { float4 positionCS : SV_POSITION; float3 local : TEXCOORD0; };
            V Vert(SummonAttributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                V o;
                float3 p = SummonPlace(v);
                o.positionCS = TransformWorldToHClip(p);
                o.local = p - _Origin.xyz;
                return o;
            }
            half Frag(V i) : SV_Target
            {
                SummonClip(i.local, i.positionCS);
                return 0;
            }
            ENDHLSL
        }
    }
    FallBack Off
}
