// Вода водопада (материал RuinsFlow из art/models/ruins): картинка струй с прозрачностью бежит вниз по модели,
// свет — общий мультяшный (OpenFWToon.hlsl). Как flowMaterial в песочнице (web/models.js).
Shader "OpenFW/ToonFall"
{
    Properties
    {
        [NoScaleOffset] _BaseMap ("Струи", 2D) = "white" {}
        _Speed ("Скорость, картинок в секунду", Float) = 0.55
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "Queue" = "Transparent" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog
            #include "OpenFWToon.hlsl"
            #include "WaterMath.hlsl"

            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
            half4 _OpenFWWaterTint; // цвет воды у берега (look.json → water.shallow), раздаёт ValleyLook
            CBUFFER_START(UnityPerMaterial)
                float _Speed;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float2 uv : TEXCOORD2;
                float fog : TEXCOORD3;
            };

            Varyings Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.uv = v.uv;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                // В OBJ v растёт вверх: картинка едет вниз, когда v прибавляется. Вторая выборка — реже и быстрее (WtFall).
                float t = _Time.y;
                float4 a = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv + float2(0.0, frac(t * _Speed)));
                float4 b = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, float2(i.uv.x * 0.71 + 0.37, i.uv.y * 0.63 + frac(t * _Speed * 1.5)));
                half4 tex = WtFall(a, b, float2(i.uv.x, -i.uv.y), t, _OpenFWWaterTint.rgb);
                half3 col = OpenFWToonShade(tex.rgb, normalize(i.normalWS), i.positionWS, 0.0);
                return half4(MixFog(col, i.fog), tex.a);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
