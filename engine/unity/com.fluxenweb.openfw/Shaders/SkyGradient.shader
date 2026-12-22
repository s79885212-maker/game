// Небо: от зенита к горизонту, мягкое солнце и плывущие облака. Числа — data/look.json → sky, sun, clouds.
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
                float3 sunDir = GetMainLight().direction;
                float s = saturate(dot(d, sunDir));
                col += _SunColor.rgb * (smoothstep(0.9995, 0.9998, s) * 2.0 + pow(s, 64.0) * 0.35);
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
