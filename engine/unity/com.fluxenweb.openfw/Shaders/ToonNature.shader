// Природа из npm run models (деревья, кусты, камни) в стиле Genshin: цвет — в вершинах (светотень «облака» кроны,
// мох и тёплые/холодные грани камней посчитаны заранее), свет — общий мультяшный (OpenFWToon.hlsl).
// Листва (материал «Листва» из Editor/NatureMeshes.cs): атлас пучков листьев с вырезом по альфе (_ALPHATEST_ON),
// ветер качает листья тем сильнее, чем выше над землёй, против солнца листья просвечивают (_Translucency).
// Карточки двусторонние в самой геометрии (обратная копия с теми же нормалями), поэтому Cull Back: изнанка не темнеет.
// Цвет вершины — линейный (NatureMeshes переводит из sRGB).
Shader "OpenFW/ToonNature"
{
    Properties
    {
        [NoScaleOffset] _BaseMap ("Атлас листвы", 2D) = "white" {}
        _Cutoff ("Порог выреза", Range(0, 1)) = 0.5
        [Toggle(_ALPHATEST_ON)] _AlphaClip ("Вырез по альфе (листва)", Float) = 0
        _Sway ("Ветер: размах, м на высоте 8 м", Float) = 0
        _Translucency ("Просвет листвы против солнца", Range(0, 1)) = 0
        _Rim ("Кайма по краю", Range(0, 1)) = 0.6
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "OpenFWToon.hlsl"
        TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
        CBUFFER_START(UnityPerMaterial)
            float _Cutoff;
            float _Sway;
            half _Translucency;
            half _Rim;
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
            half4 color : COLOR;
            float2 uv : TEXCOORD0;
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };

        // Ветер: две синусоиды и порыв из общего шума, фаза — от места дерева (соседи качаются не в такт).
        float3 NatureWorld(Attributes v)
        {
            float3 root = TransformObjectToWorld(float3(0, 0, 0));
            float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
            float h = saturate(v.positionOS.y / 8.0);
            float t = _Time.y * _OpenFWWind.y;
            float ph = dot(root.xz, float2(0.37, 0.61)) + v.positionOS.y * 0.6;
            float gust = OpenFWNoise(root.xz / max(_OpenFWWind.z, 0.1) + float2(t * 0.35, t * 0.2));
            float sway = (sin(t * 1.3 + ph) + 0.4 * sin(t * 3.1 + ph * 2.3)) * (0.6 + gust);
            positionWS.xz += float2(1.0, 0.6) * sway * _Sway * h * h;
            return positionWS;
        }

        half AlphaAt(float2 uv)
        {
            return SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, uv).a;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma shader_feature_local _ALPHATEST_ON
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fragment _ _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _CLUSTER_LIGHT_LOOP _FORWARD_PLUS
            #pragma multi_compile_fog

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                half3 color : TEXCOORD2;
                float2 uv : TEXCOORD3;
                float fog : TEXCOORD4;
            };

            Varyings Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                o.positionWS = NatureWorld(v);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.color = v.color.rgb;
                o.uv = v.uv;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half3 albedo = i.color;
                #if _ALPHATEST_ON
                    half4 tex = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv);
                    clip(tex.a - _Cutoff);
                    albedo *= tex.rgb;
                #endif
                float3 n = normalize(i.normalWS);
                half3 col = OpenFWToonShade(albedo, n, i.positionWS, _Rim);
                // Просвет: смотрим на крону против солнца — листья светятся тёплым по краю облака.
                Light light = GetMainLight();
                float3 viewDir = normalize(GetWorldSpaceViewDir(i.positionWS));
                half back = pow(saturate(dot(-viewDir, light.direction)), 4.0);
                col += albedo * light.color * back * _Translucency;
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
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma shader_feature_local _ALPHATEST_ON
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            struct V { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };
            V Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                V o;
                o.positionCS = OpenFWShadowPosition(NatureWorld(v), TransformObjectToWorldNormal(v.normalOS));
                o.uv = v.uv;
                return o;
            }
            half4 Frag(V i) : SV_Target
            {
                #if _ALPHATEST_ON
                    clip(AlphaAt(i.uv) - _Cutoff);
                #endif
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
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma shader_feature_local _ALPHATEST_ON
            struct V { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };
            V Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                V o;
                o.positionCS = TransformWorldToHClip(NatureWorld(v));
                o.uv = v.uv;
                return o;
            }
            half Frag(V i) : SV_Target
            {
                #if _ALPHATEST_ON
                    clip(AlphaAt(i.uv) - _Cutoff);
                #endif
                return 0;
            }
            ENDHLSL
        }
    }
    FallBack Off
}
