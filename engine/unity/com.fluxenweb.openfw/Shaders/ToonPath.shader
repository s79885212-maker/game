// Натуральные тропинки (PathBuilder): лента поверх земли. Цвет и прозрачность — из цвета вершин (src/world/paths.ts:
// середина — утоптанная земля, колеи темнее, край прозрачный и уходит в траву). Свет — ступенькой, как у земли.
// Лента лежит в нескольких сантиметрах над землёй; сдвиг глубины (Offset) не даёт земле проступать сквозь неё.
Shader "OpenFW/ToonPath"
{
    Properties
    {
        _Grain ("Зерно: размер м, сила", Vector) = (0.6, 0.12, 0, 0)
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "Queue" = "Transparent-10" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Offset -2, -4
            Cull Back

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fragment _ _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _CLUSTER_LIGHT_LOOP _FORWARD_PLUS
            #pragma multi_compile_fog
            #include "OpenFWToon.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Grain;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                half4 color : COLOR;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                half4 color : COLOR;
                float fog : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.color = v.color;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                // Мелкое зерно утоптанной земли — чтобы вблизи не было гладкой заливки.
                float grain = (OpenFWNoise(i.positionWS.xz / _Grain.x) - 0.5) * _Grain.y;
                half3 albedo = i.color.rgb * (1.0 + grain);
                // Край рваный: прозрачность чуть «шумит», а не идёт ровной полосой.
                half alpha = saturate(i.color.a * (0.85 + 0.3 * OpenFWNoise(i.positionWS.xz * 1.3)));
                half3 col = OpenFWToonShade(albedo, normalize(i.normalWS), i.positionWS, 0.0);
                return half4(MixFog(col, i.fog), alpha);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
