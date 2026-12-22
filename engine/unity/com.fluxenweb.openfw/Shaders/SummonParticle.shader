// Частицы существ: искры, угли, дым, брызги, пыль, снег. Цвет вершины × текстура × сила; у земли и тел тают (soft particles).
// _Cover: 0 — сложение света (искры), 1 — обычная прозрачность (дым, пыль). _Lit: 1 — освещаются солнцем (дым, камешки).
// _Haze > 0 — марево: частица не красит, а искажает кадр за собой (нужна Opaque Texture).
Shader "OpenFW/SummonParticle"
{
    Properties
    {
        [NoScaleOffset] _BaseMap ("Текстура (альфа)", 2D) = "white" {}
        _Glow ("Сила света", Float) = 1
        _Cover ("Плотность: 0 — сложение, 1 — закрывает", Range(0, 1)) = 0
        _Lit ("Освещение: 0 — светится само, 1 — солнцем", Range(0, 1)) = 0
        _Soft ("Мягкость у поверхностей, м", Float) = 0.3
        _Haze ("Марево: сдвиг кадра", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+30" "IgnoreProjector" = "True" }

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
            #pragma multi_compile_fog
            #include "SummonCommon.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            CBUFFER_START(UnityPerMaterial)
                float _Glow;
                float _Cover;
                float _Lit;
                float _Soft;
                float _Haze;
            CBUFFER_END

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; half4 color : COLOR; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; float3 normalWS : TEXCOORD1; half4 color : TEXCOORD2; float2 uv : TEXCOORD3; float fog : TEXCOORD4; };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.color = v.color;
                o.uv = v.uv;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float2 screen = GetNormalizedScreenSpaceUV(i.positionCS);
                float behind = LinearEyeDepth(SampleSceneDepth(screen), _ZBufferParams);
                float mine = -TransformWorldToView(i.positionWS).z;
                float soft = saturate((behind - mine) / max(_Soft, 0.001));
                half4 tex = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv);
                float a = tex.a * i.color.a * soft;

                if (_Haze > 0.0)
                {
                    float2 q = float2(SmNoise(float3(i.positionWS.xz * 3.0, i.positionWS.y * 3.0 - _Time.y * 2.0)), SmNoise(float3(i.positionWS.zx * 3.0 + 7.0, i.positionWS.y * 3.0 - _Time.y * 2.3))) - 0.5;
                    half3 bent = SampleSceneColor(saturate(screen + q * _Haze * a));
                    float cover = saturate(a * 3.0);
                    return half4(bent * cover, cover);
                }

                float3 n = normalize(i.normalWS);
                Light sun = GetMainLight();
                half3 light = sun.color * (0.35 + 0.65 * saturate(dot(n, sun.direction) * 0.5 + 0.5)) + max(SampleSH(n), 0.0);
                half3 col = tex.rgb * i.color.rgb * _Glow * lerp(half3(1, 1, 1), light, _Lit);
                return half4(MixFog(col, i.fog) * a, a * _Cover);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
