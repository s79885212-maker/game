// Небо: от зенита к горизонту, мягкое солнце. Числа — data/look.json → sky, sun.
Shader "OpenFW/SkyGradient"
{
    Properties
    {
        _Zenith ("Зенит", Color) = (0.31, 0.6, 0.91, 1)
        _Horizon ("Горизонт", Color) = (0.81, 0.91, 1, 1)
        _Sharpness ("Резкость перехода", Float) = 2.2
        _SunColor ("Солнце", Color) = (1, 0.95, 0.84, 1)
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
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _Zenith;
                half4 _Horizon;
                float _Sharpness;
                half4 _SunColor;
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
                return half4(col, 1);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
