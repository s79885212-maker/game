// Земля долины «кистью»: цвет поверхностей из трёх карт (основной, тёмный и светлый тон), пятна шумом,
// рваные границы, на крутых склонах — скала полосами. Свет — ступенькой (OpenFWToon.hlsl).
// Вблизи — рисунок каждого вида земли с объёмом (OpenFWGround.hlsl); номер слоя в узле — альфа карты _BaseTone.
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
        [NoScaleOffset] _GroundLayers ("Рисунки слоёв земли", 2DArray) = "" {}
        [NoScaleOffset] _GroundTable ("Числа слоёв", 2D) = "black" {}
        [NoScaleOffset] _GroundNoise ("Шум пятен и клочьев", 2D) = "linearGrey" {}
        _DetailRelief ("Рельеф: наклон, свет, тень; w — рисунок включён", Vector) = (1, 0.14, 0.55, 0)
        _GroundBlend ("Граница: рваность м, ширина; объём до м; трава до м", Vector) = (1.6, 0.35, 40, 38)
        _ReliefShadow ("Тень рельефа", Color) = (0.655, 0.659, 0.859, 1)
        _GroundSky ("Небо в лужах", Color) = (0.812, 0.914, 1, 1)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry-100" "TerrainCompatible" = "True" }

        HLSLINCLUDE
        #include "OpenFWGroundInput.hlsl"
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
            OPENFW_GROUND_FIELDS
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
        };

        // Крупные пятна «кистью»: ниже середины — к тёмному тону, выше — к светлому; мелкие — лёгкая рябь. p — место в мире Unity.
        float3 BlotchTone(float3 baseTone, float3 second, float3 lightTone, float2 p)
        {
            float n = OpenFWFbm(p / _Blotch.x);
            float3 col = lerp(baseTone, second, saturate(-(n - 0.5) * 2.2) * _Blotch.y);
            col = lerp(col, lightTone, saturate((n - 0.5) * 2.2) * _Blotch.y);
            return col * (1.0 + (OpenFWNoise(p / _Blotch.z) - 0.5) * 2.0 * _Blotch.w);
        }

        // Узел карты: строки формул идут с севера, строки текстуры — с юга.
        int2 NodeTexel(int2 node)
        {
            int last = (int)_GroundRect.w - 1;
            return int2(clamp(node.x, 0, last), last - clamp(node.y, 0, last));
        }

        // Цвет поверхности узла и номер слоя в альфе (GroundDetail.LayerNumber).
        float4 OpenFWGroundNode(int2 node)
        {
            return LOAD_TEXTURE2D(_BaseTone, NodeTexel(node));
        }

        // Цвет узла с пятнами; p — место в координатах области.
        float3 OpenFWGroundBase(int2 node, float3 color, float2 p)
        {
            int2 at = NodeTexel(node);
            return BlotchTone(color, LOAD_TEXTURE2D(_SecondTone, at).rgb, LOAD_TEXTURE2D(_LightTone, at).rgb, float2(p.x + _GroundRect.x, -p.y - _GroundRect.y));
        }

        #define OPENFW_GROUND_SURFACE
        #include "OpenFWGround.hlsl"

        // Дно и мокрая полоса у воды поверх земли: песок, галька, водоросли — как в песочнице (WaterMath.hlsl).
        half3 WithBottom(half3 col, float3 positionWS, float3 normalWS)
        {
            float2 at = (positionWS.xz - _GroundRect.xy) * _GroundRect.z;
            at.y = 1.0 - at.y; // карта воды — с севера на юг, как координаты области
            float4 look = SAMPLE_TEXTURE2D_LOD(_WaterMap, sampler_WaterMap, (at * (_GroundRect.w - 1.0) + 0.5) / _GroundRect.w, 0);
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

        // Цвет земли в точке: рисунок слоёв, пятна, скала по уклону.
        half3 GroundColor(float3 positionWS, float3 normalWS, float3 sunWS)
        {
            float2 p = positionWS.xz;
            if (_DetailRelief.w > 0.5)
            {
                // Мох рисует сам слой скалы, поэтому здесь вместо него — светлая порода.
                float3 stone = OpenFWRock(positionWS, normalWS, _RockLight.rgb, _RockDark.rgb, _RockLight.rgb, _RockSlope.z);
                float2 at = OpenFWAreaPoint(positionWS, _GroundRect);
                float3 toPoint = positionWS - _WorldSpaceCameraPos.xyz;
                float dist = length(toPoint);
                half3 drawn = OpenFWGroundColor(float3(at.x, positionWS.y, at.y), OpenFWAreaDir(normalWS), OpenFWAreaDir(sunWS), OpenFWAreaDir(toPoint / dist), dist, stone);
                return WithBottom(drawn, positionWS, normalWS);
            }
            // Старая выгрузка без рисунка: только пятна. Рваные границы — карта читается чуть сдвинутой шумом.
            float2 warp = (float2(OpenFWNoise(p / 7.0), OpenFWNoise(p / 7.0 + 31.7)) - 0.5) * 2.0 * _EdgeNoise;
            float2 uv = OpenFWCrispUV((p + warp - _GroundRect.xy) * _GroundRect.z, _GroundRect.w);
            half3 col = BlotchTone(SAMPLE_TEXTURE2D_LOD(_BaseTone, sampler_BaseTone, uv, 0).rgb, SAMPLE_TEXTURE2D_LOD(_SecondTone, sampler_SecondTone, uv, 0).rgb,
                SAMPLE_TEXTURE2D_LOD(_LightTone, sampler_LightTone, uv, 0).rgb, p);
            float rockW = smoothstep(_RockSlope.x, _RockSlope.y, normalWS.y);
            col = lerp(col, OpenFWRock(positionWS, normalWS, _RockLight.rgb, _RockDark.rgb, _Moss.rgb, _RockSlope.z), rockW);
            return WithBottom(col, positionWS, normalWS);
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
                half3 col = OpenFWToonShade(GroundColor(i.positionWS, n, GetMainLight().direction), n, i.positionWS, 0.3);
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
