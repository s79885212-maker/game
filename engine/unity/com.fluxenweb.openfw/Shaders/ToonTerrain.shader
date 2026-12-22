// Земля долины «кистью»: цвет поверхностей из трёх карт (основной, тёмный и светлый тон), пятна шумом,
// рваные границы, на крутых склонах — скала полосами. Свет — ступенькой (OpenFWToon.hlsl).
// Вблизи — рисованный луг и утоптанная земля с рельефом (OpenFWGround.hlsl); какой слой в точке — альфа карты _BaseTone.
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
        _RockSlope ("Скала: с какого и до какого уклона (cos)", Vector) = (0.866, 0.72, 3.5, 0)
        [NoScaleOffset] _MeadowDetail ("Рисунок луга", 2D) = "linearGrey" {}
        [NoScaleOffset] _EarthDetail ("Рисунок утоптанной земли", 2D) = "linearGrey" {}
        [NoScaleOffset] _GroundNoise ("Шум пятен и клочьев", 2D) = "linearGrey" {}
        _DetailTile ("Рисунок: луг м, земля м, контраст луга, земли", Vector) = (2.8, 2.6, 1, 1.15)
        _DetailMacro ("Средний план: луг, земля; z — рисунок включён", Vector) = (0.5, 0.35, 0, 0)
        _DetailRelief ("Рельеф: наклон, свет, тень", Vector) = (0.75, 0.16, 0.5, 0)
        _MeadowDark ("Луг темнее, раз", Vector) = (1, 1, 1, 1)
        _MeadowLight ("Луг светлее, раз", Vector) = (1, 1, 1, 1)
        _EarthDark ("Земля темнее, раз", Vector) = (1, 1, 1, 1)
        _EarthLight ("Земля светлее, раз", Vector) = (1, 1, 1, 1)
        _DetailUnder ("Под травой: темнее на, до м", Vector) = (0.28, 38, 0, 0)
        _ReliefShadow ("Тень рельефа", Color) = (0.655, 0.659, 0.859, 1)
        _Stone ("Камешки", Color) = (0.69, 0.678, 0.651, 1)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry-100" "TerrainCompatible" = "True" }

        HLSLINCLUDE
        #include "OpenFWGround.hlsl"

        TEXTURE2D(_BaseTone); SAMPLER(sampler_BaseTone);
        TEXTURE2D(_SecondTone); SAMPLER(sampler_SecondTone);
        TEXTURE2D(_LightTone); SAMPLER(sampler_LightTone);

        CBUFFER_START(UnityPerMaterial)
            float4 _GroundRect;
            float4 _Blotch;
            float _EdgeNoise;
            half4 _RockLight;
            half4 _RockDark;
            half4 _Moss;
            float4 _RockSlope;
            OPENFW_GROUND_FIELDS
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
        };

        // Цвет земли в точке: поверхности + пятна + скала по уклону.
        half3 GroundColor(float3 positionWS, float3 normalWS, float3 sunWS)
        {
            float2 p = positionWS.xz;
            // Рваные границы: карта читается чуть сдвинутой шумом.
            float2 warp = (float2(OpenFWNoise(p / 7.0), OpenFWNoise(p / 7.0 + 31.7)) - 0.5) * 2.0 * _EdgeNoise;
            float2 uv = OpenFWCrispUV((p + warp - _GroundRect.xy) * _GroundRect.z, _GroundRect.w);
            half4 baseMap = SAMPLE_TEXTURE2D(_BaseTone, sampler_BaseTone, uv);
            half3 baseTone = baseMap.rgb;
            half3 second = SAMPLE_TEXTURE2D(_SecondTone, sampler_SecondTone, uv).rgb;
            half3 lightTone = SAMPLE_TEXTURE2D(_LightTone, sampler_LightTone, uv).rgb;

            // Крупные пятна: ниже середины — к тёмному тону, выше — к светлому; мелкие — лёгкая рябь.
            float n = OpenFWFbm(p / _Blotch.x);
            float k = saturate((n - 0.5) * 2.2);
            half3 col = baseTone;
            col = lerp(col, second, saturate(-(n - 0.5) * 2.2) * _Blotch.y);
            col = lerp(col, lightTone, k * _Blotch.y);
            col *= 1.0 + (OpenFWNoise(p / _Blotch.z) - 0.5) * 2.0 * _Blotch.w;

            // Рисунок вблизи: альфа карты — 1 луг, 0 утоптанная земля, 0,5 — остальные поверхности (рисунка пока нет).
            float wm = saturate(baseMap.a * 2.0 - 1.0) * _DetailMacro.z;
            float we = saturate(1.0 - baseMap.a * 2.0) * _DetailMacro.z;
            float2 area = OpenFWAreaPoint(positionWS, _GroundRect);
            float3 nA = OpenFWAreaDir(normalWS);
            float3 sunA = OpenFWAreaDir(sunWS);
            float2 gx = ddx(area), gy = ddy(area);
            float broad = OpenFWGroundNoise(area, 72.0, sqrt(length(gx) * length(gy))).x;
            // Считаются оба слоя, без ветвлений: чтения текстур в ветке по точке ломают выбор mip-уровня.
            float4 dm = OpenFWGroundDetail(TEXTURE2D_ARGS(_MeadowDetail, sampler_MeadowDetail), area, gx, gy, _DetailTile.x, _DetailMacro.x, broad);
            float4 de = OpenFWGroundDetail(TEXTURE2D_ARGS(_EarthDetail, sampler_EarthDetail), area, gx, gy, _DetailTile.y, _DetailMacro.y, broad);
            // Рядом земля под живой травой темнее: тёмный низ и светлые кончики дают траве толщину.
            float under = _DetailUnder.x * (1.0 - smoothstep(_DetailUnder.y * 0.6, _DetailUnder.y, distance(positionWS, _WorldSpaceCameraPos.xyz))) * (1.0 - dm.w * 0.6);
            col = OpenFWGroundTint(col, (dm.z - under) * wm, _DetailTile.z, _MeadowDark.rgb, _MeadowLight.rgb);
            col = OpenFWGroundTint(col, de.z * we, _DetailTile.w, _EarthDark.rgb, _EarthLight.rgb);
            col = lerp(col, _Stone.rgb * (1.0 + de.z), OpenFWGroundStone(de.w) * we);
            col = OpenFWGroundRelief(col, dm.xy * wm + de.xy * we, nA, sunA, _DetailRelief.xyz, _ReliefShadow.rgb);

            // Скала на крутом.
            float rockW = smoothstep(_RockSlope.x, _RockSlope.y, normalWS.y);
            half3 rock = OpenFWRock(positionWS, normalWS, _RockLight.rgb, _RockDark.rgb, _Moss.rgb, _RockSlope.z);
            return lerp(col, rock, rockW);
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
