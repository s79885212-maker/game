// Трава пучками (GrassField рисует их GPU-instancing'ом). У корня — цвет земли под пучком
// (те же карты, что у ToonTerrain), к кончику — светлее и желтее. Кончики гнёт ветер.
// Вдали пучки плавно уменьшаются до нуля — без резкой границы. Числа — data/look.json → grass.
Shader "OpenFW/ToonGrass"
{
    Properties
    {
        [NoScaleOffset] _BaseTone ("Основной тон поверхностей", 2D) = "white" {}
        [NoScaleOffset] _SecondTone ("Тёмный тон пятен", 2D) = "gray" {}
        _GroundRect ("Карта: minX, minZ, 1/размер", Vector) = (-200, -200, 0.0025, 0)
        _Tip ("Кончик", Color) = (0.85, 0.94, 0.54, 1)
        _Params ("Доля кончика, видно до м, редеет с м, размер пятен м", Vector) = (0.55, 38, 26, 9)
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }
        Cull Off

        HLSLINCLUDE
        #include "OpenFWToon.hlsl"
        TEXTURE2D(_BaseTone); SAMPLER(sampler_BaseTone);
        TEXTURE2D(_SecondTone); SAMPLER(sampler_SecondTone);
        CBUFFER_START(UnityPerMaterial)
            float4 _GroundRect;
            half4 _Tip;
            float4 _Params;
        CBUFFER_END

        struct Attributes
        {
            float4 positionOS : POSITION;
            float2 uv : TEXCOORD0; // y — доля высоты (0 у корня, 1 на кончике)
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };

        // Пучок в мире: уменьшение вдали + наклон ветром (сильнее к кончику).
        float3 GrassWorld(Attributes v, out float3 root)
        {
            root = TransformObjectToWorld(float3(0, 0, 0));
            float3 positionWS = TransformObjectToWorld(v.positionOS.xyz);
            float dist = distance(root.xz, _WorldSpaceCameraPos.xz);
            float fade = 1.0 - smoothstep(_Params.z, _Params.y, dist);
            positionWS = root + (positionWS - root) * fade;

            float h = v.uv.y * v.uv.y;
            float t = _Time.y * _OpenFWWind.y;
            float gust = OpenFWNoise(root.xz / max(_OpenFWWind.z, 0.1) + float2(t * 0.35, t * 0.2));
            float sway = sin(t * 2.1 + root.x * 0.7 + root.z * 0.5) * 0.35 + gust;
            positionWS.xz += float2(0.8, 0.45) * sway * _OpenFWWind.x * h * fade;
            positionWS.y -= abs(sway) * _OpenFWWind.x * 0.3 * h * fade;
            return positionWS;
        }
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
                half3 rootColor : TEXCOORD1;
                float height : TEXCOORD2;
                float fog : TEXCOORD3;
            };

            Varyings Vert(Attributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o;
                float3 root;
                o.positionWS = GrassWorld(v, root);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                float2 uv = (root.xz - _GroundRect.xy) * _GroundRect.z;
                half3 baseTone = SAMPLE_TEXTURE2D_LOD(_BaseTone, sampler_BaseTone, uv, 0).rgb;
                half3 second = SAMPLE_TEXTURE2D_LOD(_SecondTone, sampler_SecondTone, uv, 0).rgb;
                // Те же пятна, что на земле, — трава не отличается от земли у корня.
                float n = OpenFWFbm(root.xz / _Params.w);
                o.rootColor = lerp(baseTone, second, saturate(-(n - 0.5) * 2.2) * 0.55);
                o.height = v.uv.y;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half3 col = lerp(i.rootColor * 0.85, lerp(i.rootColor, _Tip.rgb, _Params.x), smoothstep(0.0, 1.0, i.height));
                // Нормаль травы — вверх: поле освещается ровно, как земля, без «шума» от граней.
                col = OpenFWToonShade(col, float3(0, 1, 0), i.positionWS, 0.0);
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
            #pragma multi_compile_instancing
            float4 Vert(Attributes v) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(v);
                float3 root;
                return TransformWorldToHClip(GrassWorld(v, root));
            }
            half Frag() : SV_Target { return 0; }
            ENDHLSL
        }
    }
    FallBack Off
}
