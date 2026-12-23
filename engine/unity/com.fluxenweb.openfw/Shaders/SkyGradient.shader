// Небо: от зенита к горизонту, солнце, луна, звёзды и плывущие облака. Числа — data/look.json → sky, sun, clouds;
// цвета по часу и место светил — DayNight (data/daycycle.json). Те же формулы — src/world/sky.ts и web/valley-sky.js.
Shader "OpenFW/SkyGradient"
{
    Properties
    {
        _Zenith ("Зенит", Color) = (0.31, 0.6, 0.91, 1)
        _Horizon ("Горизонт", Color) = (0.81, 0.91, 1, 1)
        _Sharpness ("Резкость перехода", Float) = 2.2
        _SunColor ("Солнце", Color) = (1, 0.95, 0.84, 1)
        _CloudColor ("Облака: свет", Color) = (1, 1, 1, 1)
        _CloudShade ("Облака: тень", Color) = (0.79, 0.84, 0.95, 1)
        _Clouds ("Облака: доля, мягкость, крупность, ветер", Vector) = (0, 0.18, 1.6, 0.008)
        _CloudOpacity ("Облака: плотность", Float) = 0.9
    }
    SubShader
    {
        Tags { "Queue" = "Background" "RenderType" = "Background" "PreviewType" = "Skybox" "RenderPipeline" = "UniversalPipeline" }
        Cull Off ZWrite Off

        Pass
        {
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "OpenFWToon.hlsl" // Core, Lighting и шум OpenFWFbm

            CBUFFER_START(UnityPerMaterial)
                half4 _Zenith;
                half4 _Horizon;
                float _Sharpness;
                half4 _SunColor;
                half4 _CloudColor;
                half4 _CloudShade;
                float4 _Clouds;
                float _CloudOpacity;
            CBUFFER_END

            // Время суток (DayNight): направления на солнце и луну, w — 1 − cos радиуса диска (0 — часы не идут); их цвета.
            float4 _OpenFWSunDir;
            float4 _OpenFWMoonDir;
            half4 _OpenFWSunColor;
            half4 _OpenFWMoonColor;

            // Звёзды: клетки на плоскости неба, в каждой пятой — точка. Место постоянное, мерцания нет.
            float Stars(float3 d)
            {
                if (d.y <= 0.02) return 0.0;
                float2 p = float2(d.x, -d.z) / (d.y + 0.6) * 26.0;
                float2 i = floor(p);
                if (OpenFWHash(i + float2(3.7, 11.3)) > 0.2) return 0.0;
                float2 c = 0.25 + 0.5 * float2(OpenFWHash(i + float2(51.1, 7.9)), OpenFWHash(i + float2(19.4, 83.2)));
                float size = 0.035 + 0.05 * OpenFWHash(i + float2(5.5, 29.8));
                return (1.0 - smoothstep(size * 0.4, size, distance(p - i, c))) * smoothstep(0.02, 0.25, d.y);
            }

            // Диск и сияние светила: halo — вокруг диска, wide — широкое зарево у горизонта.
            half3 Body(half3 col, float3 d, float4 at, half3 c, float halo, float wide)
            {
                if (at.y < -0.12) return col;
                float near = saturate(dot(d, at.xyz));
                float rise = smoothstep(-0.12, 0.02, at.y);
                float shine = max(pow(near, 64.0) * halo, pow(near, 8.0) * wide) * rise;
                float face = (1.0 - smoothstep(at.w * 0.8, at.w * 1.2, 1.0 - near)) * rise * smoothstep(-0.01, 0.01, d.y);
                return lerp(lerp(col, c, shine), c * 1.6, face); // диск ярче белого: свечение (Bloom)
            }

            struct Attributes { float4 positionOS : POSITION; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 dir : TEXCOORD0; };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.dir = v.positionOS.xyz;
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float3 d = normalize(i.dir);
                float up = saturate(d.y);
                half3 col = lerp(_Horizon.rgb, _Zenith.rgb, pow(up, 1.0 / max(_Sharpness, 0.1)));
                // Ниже горизонта — цвет горизонта (там горы и туман).
                col = d.y < 0 ? _Horizon.rgb : col;
                if (_OpenFWSunDir.w > 0.0)
                {
                    if (_OpenFWDay.w > 0.0) col += Stars(d) * _OpenFWDay.w;
                    col = Body(col, d, _OpenFWSunDir, _OpenFWSunColor.rgb, 0.6, 0.6 * (1.0 - smoothstep(0.02, 0.45, _OpenFWSunDir.y)));
                    col = Body(col, d, _OpenFWMoonDir, _OpenFWMoonColor.rgb, 0.35, 0.0);
                }
                else
                {
                    float3 sunDir = GetMainLight().direction;
                    float s = saturate(dot(d, sunDir));
                    col += _SunColor.rgb * (smoothstep(0.9995, 0.9998, s) * 2.0 + pow(s, 64.0) * 0.35);
                }
                // Облака: шум на плоскости над головой; у горизонта растворяются в дымке.
                if (_Clouds.x > 0.001 && d.y > 0.0)
                {
                    float2 p = d.xz / (d.y + 0.15) * _Clouds.z + _Time.y * _Clouds.w * float2(1.0, 0.35);
                    float n = OpenFWFbm(p);
                    float from = 1.0 - _Clouds.x;
                    float cloud = smoothstep(from - _Clouds.y, from + _Clouds.y, n);
                    float thick = smoothstep(from, from + 0.3, n);
                    half3 tone = lerp(_CloudColor.rgb, _CloudShade.rgb, thick);
                    col = lerp(col, tone, cloud * _CloudOpacity * smoothstep(0.02, 0.2, d.y));
                }
                return half4(col, 1);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
