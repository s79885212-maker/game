// Звери долины (art/models/creatures): окрас — в цвете вершин (линейный), карт нет; свет — общий мультяшный (OpenFWToon.hlsl).
// Одна краска на вид поверхности: матовая шерсть, глянцевые глаза (_Gloss), светящееся (_Glow; у мотылька — сам окрас, _Glow.a).
// _Flash — вспышка от удара и оттенок подчинённого: цвет и доля. _GlowPower — ночью мотыльки ярче (CreatureLife).
Shader "OpenFW/ToonCreature"
{
    Properties
    {
        _Color ("Множитель цвета", Vector) = (1, 1, 1, 1)
        _Glow ("Свечение: цвет; a — доля своего окраса", Vector) = (0, 0, 0, 0)
        _GlowPower ("Сила свечения", Float) = 1
        _Gloss ("Блик: 0 — матовый, 1 — зеркальный", Range(0, 1)) = 0
        _Rim ("Кайма по краю", Range(0, 1)) = 0.6
        _Flash ("Вспышка: цвет, доля", Vector) = (1, 1, 1, 0)
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Стороны", Float) = 2
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }
        Cull [_Cull]

        HLSLINCLUDE
        #include "OpenFWToon.hlsl"
        CBUFFER_START(UnityPerMaterial)
            half4 _Color;
            half4 _Glow;
            half4 _Flash;
            float _GlowPower;
            half _Gloss;
            half _Rim;
            float _Cull;
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
            half4 color : COLOR;
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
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
                half3 color : TEXCOORD2;
                float fog : TEXCOORD3;
            };

            Varyings Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.color = v.color.rgb;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i, bool front : SV_IsFrontFace) : SV_Target
            {
                float3 n = normalize(i.normalWS) * (front ? 1.0 : -1.0);
                half3 col = OpenFWToonShade(i.color * _Color.rgb, n, i.positionWS, _Rim);
                // Блик в глазах: чёткое пятнышко от солнца.
                Light sun = GetMainLight();
                float3 h = normalize(normalize(GetWorldSpaceViewDir(i.positionWS)) + sun.direction);
                float spark = pow(saturate(dot(n, h)), exp2(2.0 + 8.0 * _Gloss));
                col += sun.color * (smoothstep(0.35, 0.6, spark) * _Gloss * _Gloss);
                col += (_Glow.rgb + i.color * _Glow.a) * _GlowPower;
                col = lerp(col, _Flash.rgb, _Flash.a);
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
            #pragma multi_compile_instancing
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            float4 Vert(Attributes v) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(v);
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
            #pragma multi_compile_instancing
            float4 Vert(Attributes v) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(v);
                return TransformWorldToHClip(TransformObjectToWorld(v.positionOS.xyz));
            }
            half Frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    FallBack Off
}
