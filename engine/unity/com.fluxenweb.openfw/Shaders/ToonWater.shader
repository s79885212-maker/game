// Вода в духе аниме: бирюзовая у берега, синяя на глубине, белая пена полосой у кромки, рябь и блёстки.
// Глубина — в каждом пикселе: уровень глади минус высота земли из карты высот (_HeightMap, метры),
// поэтому текстура глубины камеры не нужна, а над сушей (гладь продлена на берег) вода не рисуется.
// Числа — data/look.json → water.
Shader "OpenFW/ToonWater"
{
    Properties
    {
        [NoScaleOffset] _HeightMap ("Высоты земли, м", 2D) = "black" {}
        _GroundRect ("Карта: minX, minZ, 1/размер, узлов", Vector) = (-200, -200, 0.0025, 513)
        _DeepAt ("Полностью тёмная с глубины, м", Float) = 2.5
        _Shallow ("У берега", Color) = (0.5, 0.9, 0.85, 1)
        _Deep ("На глубине", Color) = (0.12, 0.42, 0.66, 1)
        _Opacity ("Прозрачность: у берега, на глубине", Vector) = (0.55, 0.92, 0, 0)
        _Foam ("Пена", Color) = (1, 1, 1, 1)
        _FoamParams ("Пена: ширина (доля глубины), сила", Vector) = (0.18, 0.85, 0, 0)
        _Ripple ("Рябь: размер м, скорость, сила, блёстки", Vector) = (3.5, 0.6, 0.35, 0.8)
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
            Cull Back

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog
            #include "OpenFWToon.hlsl"

            TEXTURE2D(_HeightMap); SAMPLER(sampler_HeightMap);
            CBUFFER_START(UnityPerMaterial)
                float4 _GroundRect;
                float _DeepAt;
                half4 _Shallow;
                half4 _Deep;
                float4 _Opacity;
                half4 _Foam;
                float4 _FoamParams;
                float4 _Ripple;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float fog : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float2 p = i.positionWS.xz;
                float t = _Time.y * _Ripple.y;
                float2 uv = (p - _GroundRect.xy) * _GroundRect.z;
                float ground = SAMPLE_TEXTURE2D(_HeightMap, sampler_HeightMap, uv).r;
                float meters = i.positionWS.y - ground;
                clip(meters); // гладь над сушей не рисуется
                float depth = saturate(meters / _DeepAt);

                // Рябь: наклон нормали по двум бегущим слоям шума.
                float2 q = p / _Ripple.x;
                float n1 = OpenFWNoise(q + float2(t, t * 0.7));
                float n2 = OpenFWNoise(q * 1.7 - float2(t * 0.8, -t * 0.5));
                float3 normal = normalize(float3((n1 - 0.5) * _Ripple.z, 1.0, (n2 - 0.5) * _Ripple.z));

                half3 col = lerp(_Shallow.rgb, _Deep.rgb, smoothstep(0.0, 1.0, depth));
                half alpha = lerp(_Opacity.x, _Opacity.y, depth);

                // Пена у берега: полоса, которая «дышит», края рваные.
                float foamEdge = _FoamParams.x * (0.7 + 0.6 * OpenFWNoise(p * 0.9 + t * 0.6));
                float foam = (1.0 - smoothstep(foamEdge * 0.6, foamEdge, depth)) * _FoamParams.y;
                col = lerp(col, _Foam.rgb, foam);
                alpha = lerp(alpha, 1.0, foam);

                col = OpenFWToonShade(col, normal, i.positionWS, 0.0);

                // Блёстки солнца: редкие яркие точки там, где рябь смотрит на солнце.
                Light light = GetMainLight();
                float3 viewDir = normalize(GetWorldSpaceViewDir(i.positionWS));
                float3 h = normalize(light.direction + viewDir);
                float spec = pow(saturate(dot(normal, h)), 180.0);
                float sparkle = step(0.55, spec) * step(0.62, OpenFWNoise(p * 2.5 + t * 2.0)) * _Ripple.w;
                col += light.color * sparkle;
                // Френель: под скользящим взглядом вода светлее и плотнее.
                float fres = pow(1.0 - saturate(dot(normal, viewDir)), 4.0);
                col = lerp(col, _Shallow.rgb * 1.2, fres * 0.35);
                alpha = saturate(alpha + fres * 0.3);

                return half4(MixFog(col, i.fog), alpha);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
