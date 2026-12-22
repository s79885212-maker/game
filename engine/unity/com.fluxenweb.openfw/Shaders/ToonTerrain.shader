// Земля долины «кистью»: цвет поверхностей из трёх карт (основной, тёмный и светлый тон), пятна шумом,
// рваные границы, на крутых склонах — скала полосами. Свет — ступенькой (OpenFWToon.hlsl).
// Карты и числа кладёт импорт (LookBuilder) из data/area.json и data/look.json.
Shader "OpenFW/ToonTerrain"
{
    Properties
    {
        [NoScaleOffset] _BaseTone ("Основной тон поверхностей", 2D) = "white" {}
        [NoScaleOffset] _SecondTone ("Тёмный тон пятен", 2D) = "gray" {}
        [NoScaleOffset] _LightTone ("Светлый тон пятен", 2D) = "white" {}
        _GroundRect ("Карта: minX, minZ, 1/размер, узлов", Vector) = (-200, -200, 0.0025, 513)
        _Blotch ("Пятна: размер м, сила, мелкие м, мелкая сила", Vector) = (9, 0.55, 1.6, 0.12)
        _EdgeNoise ("Рваные границы, м", Float) = 2.5
        _RockLight ("Скала светлая", Color) = (0.66, 0.64, 0.63, 1)
        _RockDark ("Скала тёмная", Color) = (0.55, 0.51, 0.47, 1)
        _Moss ("Мох на уступах", Color) = (0.44, 0.6, 0.29, 1)
        [NoScaleOffset] _WaterMap ("Вода: берег и болото", 2D) = "black" {}
        _SandLight ("Дно: песок светлый", Color) = (0.94, 0.88, 0.69, 1)
        _SandDark ("Дно: песок тёмный", Color) = (0.8, 0.71, 0.48, 1)
        _StoneLight ("Дно: камни светлые", Color) = (0.87, 0.82, 0.72, 1)
        _StoneDark ("Дно: камни тёмные", Color) = (0.54, 0.53, 0.5, 1)
        _WeedLight ("Дно: водоросли светлые", Color) = (0.35, 0.59, 0.27, 1)
        _WeedDark ("Дно: водоросли тёмные", Color) = (0.18, 0.36, 0.21, 1)
        _RockSlope ("Скала: с какого и до какого уклона (cos)", Vector) = (0.866, 0.72, 3.5, 0)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry-100" "TerrainCompatible" = "True" }

        HLSLINCLUDE
        #include "OpenFWToon.hlsl"
        #include "WaterMath.hlsl"

        TEXTURE2D(_BaseTone); SAMPLER(sampler_BaseTone);
        TEXTURE2D(_SecondTone); SAMPLER(sampler_SecondTone);
        TEXTURE2D(_LightTone); SAMPLER(sampler_LightTone);
        TEXTURE2D(_WaterMap); SAMPLER(sampler_WaterMap);

        CBUFFER_START(UnityPerMaterial)
            float4 _GroundRect;
            float4 _Blotch;
            float _EdgeNoise;
            half4 _RockLight;
            half4 _RockDark;
            half4 _Moss;
            float4 _RockSlope;
            half4 _SandLight;
            half4 _SandDark;
            half4 _StoneLight;
            half4 _StoneDark;
            half4 _WeedLight;
            half4 _WeedDark;
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
        };

        // Цвет земли в точке: поверхности + пятна + скала по уклону.
        half3 GroundColor(float3 positionWS, float3 normalWS)
        {
            float2 p = positionWS.xz;
            // Рваные границы: карта читается чуть сдвинутой шумом.
            float2 warp = (float2(OpenFWNoise(p / 7.0), OpenFWNoise(p / 7.0 + 31.7)) - 0.5) * 2.0 * _EdgeNoise;
            float2 uv = OpenFWCrispUV((p + warp - _GroundRect.xy) * _GroundRect.z, _GroundRect.w);
            half3 baseTone = SAMPLE_TEXTURE2D(_BaseTone, sampler_BaseTone, uv).rgb;
            half3 second = SAMPLE_TEXTURE2D(_SecondTone, sampler_SecondTone, uv).rgb;
            half3 lightTone = SAMPLE_TEXTURE2D(_LightTone, sampler_LightTone, uv).rgb;

            // Крупные пятна: ниже середины — к тёмному тону, выше — к светлому; мелкие — лёгкая рябь.
            float n = OpenFWFbm(p / _Blotch.x);
            float k = saturate((n - 0.5) * 2.2);
            half3 col = baseTone;
            col = lerp(col, second, saturate(-(n - 0.5) * 2.2) * _Blotch.y);
            col = lerp(col, lightTone, k * _Blotch.y);
            col *= 1.0 + (OpenFWNoise(p / _Blotch.z) - 0.5) * 2.0 * _Blotch.w;

            // Скала на крутом.
            float rockW = smoothstep(_RockSlope.x, _RockSlope.y, normalWS.y);
            half3 rock = OpenFWRock(positionWS, normalWS, _RockLight.rgb, _RockDark.rgb, _Moss.rgb, _RockSlope.z);
            col = lerp(col, rock, rockW);

            // Дно и мокрая полоса у воды: песок, галька, водоросли — как в песочнице (WaterMath.hlsl).
            float2 at = (p - _GroundRect.xy) * _GroundRect.z;
            at.y = 1.0 - at.y; // карта воды — с севера на юг, как координаты области
            float4 look = SAMPLE_TEXTURE2D(_WaterMap, sampler_WaterMap, (at * (_GroundRect.w - 1.0) + 0.5) / _GroundRect.w);
            float shore = WtShore(look);
            if (shore > -2.0)
            {
                float2 q = at / _GroundRect.z;
                float fine = 1.0 - smoothstep(35.0, 80.0, distance(GetCameraPositionWS(), positionWS));
                float3 bottom = WtBottom(q, shore, WtMurk(look), fine, _SandLight.rgb, _SandDark.rgb, _StoneLight.rgb, _StoneDark.rgb, _WeedLight.rgb, _WeedDark.rgb);
                col = lerp(col, bottom, WtBank(q, shore, normalWS.y));
            }
            return col;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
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
                float fog : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float3 n = normalize(i.normalWS);
                half3 col = OpenFWToonShade(GroundColor(i.positionWS, n), n, i.positionWS, 0.3);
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
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW

            float4 Vert(Attributes v) : SV_POSITION
            {
                return OpenFWShadowPosition(TransformObjectToWorld(v.positionOS.xyz), TransformObjectToWorldNormal(v.normalOS));
            }
            half4 Frag() : SV_Target { return 0; }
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
            float4 Vert(Attributes v) : SV_POSITION { return TransformObjectToHClip(v.positionOS.xyz); }
            half Frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    FallBack Off
}
