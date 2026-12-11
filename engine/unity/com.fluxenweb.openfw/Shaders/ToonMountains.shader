// Дальние горы за краем карты: внизу и на пологом — зелень, на крутом — скала полосами, наверху — снег.
// Свет — ступенькой; даль уходит в дымку тумана (RenderSettings.fog из data/look.json → sky.fog).
Shader "OpenFW/ToonMountains"
{
    Properties
    {
        _Green ("Зелень пологих склонов", Color) = (0.35, 0.57, 0.29, 1)
        _GreenDark ("Зелень тёмная", Color) = (0.18, 0.39, 0.2, 1)
        _RockLight ("Скала светлая", Color) = (0.66, 0.64, 0.63, 1)
        _RockDark ("Скала тёмная", Color) = (0.49, 0.47, 0.52, 1)
        _Moss ("Мох на уступах", Color) = (0.44, 0.6, 0.29, 1)
        _Snow ("Снег", Color) = (0.96, 0.97, 1, 1)
        _Params ("Уклон скалы (cos от, до), полоса м, снег с высоты м", Vector) = (0.85, 0.62, 9, 150)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "OpenFWToon.hlsl"
        CBUFFER_START(UnityPerMaterial)
            half4 _Green;
            half4 _GreenDark;
            half4 _RockLight;
            half4 _RockDark;
            half4 _Moss;
            half4 _Snow;
            float4 _Params;
        CBUFFER_END
        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
        };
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
                float2 p = i.positionWS.xz;
                float h = i.positionWS.y;

                half3 green = lerp(_GreenDark.rgb, _Green.rgb, OpenFWFbm(p / 40.0));
                half3 rock = OpenFWRock(i.positionWS, n, _RockLight.rgb, _RockDark.rgb, _Moss.rgb, _Params.z);
                half3 col = lerp(green, rock, smoothstep(_Params.x, _Params.y, n.y));
                // Снег: выше границы, на пологом держится лучше; граница рваная.
                float snowLine = _Params.w + (OpenFWNoise(p / 35.0) - 0.5) * 30.0;
                float snow = smoothstep(snowLine - 1.5, snowLine + 1.5, h) * smoothstep(0.42, 0.52, n.y);
                col = lerp(col, _Snow.rgb, snow);

                col = OpenFWToonShade(col, n, i.positionWS, 0.2);
                return half4(MixFog(col, i.fog), 1);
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
            float4 Vert(Attributes v) : SV_POSITION { return TransformObjectToHClip(v.positionOS.xyz); }
            half Frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    FallBack Off
}
