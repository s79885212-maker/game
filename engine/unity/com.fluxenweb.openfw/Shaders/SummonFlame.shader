// Языки пламени: прозрачные, светятся сами. Развёртка дрожит бегущим шумом, кончики тянутся вверх (кончик — где карта прозрачна),
// край рвётся, центр горячее края. _Cover: 0 — чистое сложение света, 1 — плотное пламя, которое закрывает то, что за ним.
Shader "OpenFW/SummonFlame"
{
    Properties
    {
        [NoScaleOffset] _BaseMap ("Пламя (RGBA)", 2D) = "white" {}
        _Glow ("Свечение: цвет × сила", Vector) = (4, 4, 4, 1)
        _Distort ("Дрожь: размер м, скорость, сдвиг uv", Vector) = (0.3, 1.5, 0.03, 0)
        _Lift ("Кончики: высота м, скорость", Vector) = (0.25, 2.5, 0, 0)
        _HeatCenter ("Жар: центр", Vector) = (1, 1, 1, 1)
        _HeatEdge ("Жар: край", Vector) = (1, 0.4, 0.2, 1)
        _HeatPower ("Жар: степень", Float) = 1
        _Cover ("Плотность: 0 — сложение, 1 — закрывает", Range(0, 1)) = 0.5
        _Origin ("Точка опоры (мир)", Vector) = (0, 0, 0, 3)
        _State ("Появление, вспышка, зерно, призрак", Vector) = (1, 0, 0, 0)
        _GhostColor ("Цвет призрака", Vector) = (0.6, 0.9, 1, 1)
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+20" "IgnoreProjector" = "True" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Blend One OneMinusSrcAlpha
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma multi_compile_fog
            #include "SummonCommon.hlsl"
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            CBUFFER_START(UnityPerMaterial)
                half4 _Glow;
                float4 _Distort;
                float4 _Lift;
                half4 _HeatCenter;
                half4 _HeatEdge;
                half4 _GhostColor;
                float4 _Origin;
                float4 _State;
                float _HeatPower;
                float _Cover;
            CBUFFER_END

            SummonVaryings Vert(SummonAttributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                float3 p = TransformObjectToWorld(v.positionOS.xyz);
                float tip = 1.0 - SAMPLE_TEXTURE2D_LOD(_BaseMap, sampler_BaseMap, v.uv, 0).a;
                p += SmFlameLift(p - _Origin.xyz + _State.z * 20.0, _Time.y, tip, _Lift.x, _Lift.y);
                return SummonVertex(v, p, _Origin.xyz);
            }

            half4 Frag(SummonVaryings i) : SV_Target
            {
                float t = _Time.y + _State.z * 40.0;
                clip(SmAppear(i.local, i.local.y / max(_Origin.w, 0.1), _State.x));
                float3 view = normalize(GetWorldSpaceViewDir(i.positionWS));
                float ndv = abs(dot(normalize(i.normalWS), view));

                float2 shift = SmFlowOffset(i.local, -t, _Distort.x, _Distort.y, _Distort.z);
                half4 tex = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv + shift);
                float a = SmFlameAlpha(tex.a, i.local, t, _Distort.y) * (1.0 - _State.w * 0.5);
                half3 col = tex.rgb * _Glow.rgb * SmHeat(ndv, _HeatCenter.rgb, _HeatEdge.rgb, _HeatPower);
                col = lerp(col, _GhostColor.rgb, _State.w * 0.8) + _State.y;
                return half4(MixFog(col, i.fog) * a, a * _Cover);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
