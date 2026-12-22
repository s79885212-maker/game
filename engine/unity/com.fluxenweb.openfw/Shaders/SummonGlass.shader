// Вода и лёд: сквозь тело видно мир, сдвинутый нормалью (преломление, _CameraOpaqueTexture), толща красит, край светлеет и
// отражает небо, солнце и огни дают острые блики. Вода: рябь двумя слоями навстречу и волна вершин. Лёд — то же без движения,
// а иней (шероховатые места карты) матовый. Непрозрачные части (ядро, глаза, кристаллы) уже есть в снимке кадра — их видно сквозь тело.
// Пишет глубину и рисует только ближнюю поверхность: прозрачное тело не просвечивает само через себя кусками.
Shader "OpenFW/SummonGlass"
{
    Properties
    {
        [NoScaleOffset] _BaseMap ("Цвет", 2D) = "white" {}
        [NoScaleOffset] [Normal] _BumpMap ("Нормали", 2D) = "bump" {}
        [NoScaleOffset] _RoughMap ("Шероховатость", 2D) = "white" {}
        _Color ("Множитель цвета", Vector) = (1, 1, 1, 1)
        _Deep ("Цвет толщи", Vector) = (0.2, 0.6, 0.9, 1)
        _Edge ("Цвет края", Vector) = (0.6, 0.9, 1, 1)
        _Glass ("Преломление, густота, муть, зеркальность", Vector) = (0.12, 0.8, 0.1, 1)
        _Ripple ("Рябь: размер м, скорость, сила", Vector) = (0.25, 0.8, 0.25, 0)
        _Wave ("Волна вершин: м, скорость", Vector) = (0.01, 2, 0, 0)
        _Frost ("Иней: шероховатость от, до, сила", Vector) = (2, 3, 0, 0)
        _Gloss ("Шероховатость глади, степень края, сила блика", Vector) = (0.05, 3, 1, 0)
        _EdgeGlow ("Кромка появления", Vector) = (1, 2, 3, 1)
        _Origin ("Точка опоры (мир)", Vector) = (0, 0, 0, 3)
        _State ("Появление, вспышка, зерно, призрак", Vector) = (1, 0, 0, 0)
        _GhostColor ("Цвет призрака", Vector) = (0.6, 0.9, 1, 1)
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+10" "IgnoreProjector" = "True" }

        HLSLINCLUDE
        #include "SummonCommon.hlsl"
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"
        TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
        TEXTURE2D(_BumpMap); SAMPLER(sampler_BumpMap);
        TEXTURE2D(_RoughMap); SAMPLER(sampler_RoughMap);
        CBUFFER_START(UnityPerMaterial)
            half4 _Color;
            half4 _Deep;
            half4 _Edge;
            half4 _EdgeGlow;
            half4 _GhostColor;
            float4 _Glass;
            float4 _Ripple;
            float4 _Wave;
            float4 _Frost;
            float4 _Gloss;
            float4 _Origin;
            float4 _State;
        CBUFFER_END

        float3 GlassWorld(SummonAttributes v)
        {
            float3 p = TransformObjectToWorld(v.positionOS.xyz);
            return p + TransformObjectToWorldNormal(v.normalOS) * SmWave(p - _Origin.xyz, _Time.y + _State.z * 10.0, _Wave.y) * _Wave.x;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Blend One Zero
            ZWrite On
            Cull Back

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _ADDITIONAL_LIGHTS
            #pragma multi_compile_fragment _ _CLUSTER_LIGHT_LOOP _FORWARD_PLUS
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog

            SummonVaryings Vert(SummonAttributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                return SummonVertex(v, GlassWorld(v), _Origin.xyz);
            }

            half4 Frag(SummonVaryings i) : SV_Target
            {
                float left = SmAppear(i.local, i.local.y / max(_Origin.w, 0.1), _State.x);
                clip(left);
                float t = _Time.y + _State.z * 40.0;

                float3 n = SummonNormal(i, UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, i.uv)), true);
                n = SmRipple(n, i.local, t, _Ripple.x, _Ripple.y, _Ripple.z);
                float3 view = normalize(GetWorldSpaceViewDir(i.positionWS));
                float ndv = saturate(dot(n, view));

                half4 base = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv) * _Color;
                float rough = SAMPLE_TEXTURE2D(_RoughMap, sampler_RoughMap, i.uv).g;
                float frost = smoothstep(_Frost.x, _Frost.y, rough) * _Frost.z;

                // Преломление: сдвиг по экрану нормалью в осях камеры; вдали меньше — иначе мир «рвётся».
                float3 nv = TransformWorldToViewDir(n);
                float away = max(-TransformWorldToView(i.positionWS).z, 0.5);
                float2 screen = GetNormalizedScreenSpaceUV(i.positionCS);
                half3 scene = SampleSceneColor(saturate(screen - nv.xy * _Glass.x * saturate(4.0 / away)));

                Light sun;
                half lit = OpenFWLitAmount(n, i.positionWS, sun);
                half3 light = sun.color * (0.35 + 0.65 * lit) + max(SampleSH(n), 0.0);
                half3 lamps = OpenFWLamps(i.positionWS, n);
                half3 env = SummonReflection(reflect(-view, n), _Gloss.x);
                float fres = SmFresnel(ndv, _Gloss.y);
                half3 col = SmGlass(scene, env, _Deep.rgb, base.rgb, _Edge.rgb, light + lamps, ndv, fres, _Glass.y, _Glass.z, _Glass.w);

                // Блики солнца: узкие и яркие, под Bloom.
                float3 h = normalize(sun.direction + view);
                float gloss = exp2(10.0 * (1.0 - _Gloss.x));
                col += sun.color * (pow(saturate(dot(n, h)), gloss) * _Gloss.z * sun.shadowAttenuation);

                // Иней: матовый, своего цвета, сквозь него не видно.
                col = lerp(col, base.rgb * (light + lamps), frost);

                col += _EdgeGlow.rgb * SmAppearEdge(left) * (1.0 - step(0.999, _State.x));
                col = lerp(col, scene * 0.5 + _GhostColor.rgb * (0.15 + fres), _State.w * 0.8);
                col += _State.y;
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
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
            struct V { float4 positionCS : SV_POSITION; float3 local : TEXCOORD0; };
            V Vert(SummonAttributes v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                V o;
                float3 p = GlassWorld(v);
                o.positionCS = OpenFWShadowPosition(p, TransformObjectToWorldNormal(v.normalOS));
                o.local = p - _Origin.xyz;
                return o;
            }
            half4 Frag(V i) : SV_Target
            {
                clip(SmAppear(i.local, i.local.y / max(_Origin.w, 0.1), _State.x));
                // Тень прозрачного тела — редкая: сетка через пиксель.
                float2 cell = floor(fmod(i.positionCS.xy, 2.0));
                clip(0.5 - abs(cell.x - cell.y));
                return 0;
            }
            ENDHLSL
        }
    }
    FallBack Off
}
