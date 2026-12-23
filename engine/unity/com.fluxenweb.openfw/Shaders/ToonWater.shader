// Вода долины: отражение берегов и неба, прозрачное мелководье, блики, пена и рябь по течению.
// Формулы — WaterMath.hlsl: их же читает песочница (web/valley-water.js), поэтому вода в игре и в браузере одна.
// Глубина — уровень глади минус высота земли из карты высот (_HeightMap, метры); течение, бурление и расстояние до берега —
// из карты _WaterMap (src/world/water-look.ts, npm run terrain → waterflow.rgba8). Дно рисует земля (ToonTerrain → WtBottom).
//
// Отражение — по снимку кадра и глубины (look.json → lights.sceneCopy): луч от глади идёт по экрану, пока не упрётся
// в берег или дерево. Чего на экране нет, то заменяет небо с облаками. Шагов луча — look.json → water.reflect.steps:
// 0 — отражается одно небо (дёшево). Нет снимка кадра — вода просто прозрачная, без преломления.
Shader "OpenFW/ToonWater"
{
    Properties
    {
        [NoScaleOffset] _HeightMap ("Высоты земли, м", 2D) = "black" {}
        [NoScaleOffset] _WaterMap ("Течение, бурление, берег", 2D) = "gray" {}
        _GroundRect ("Карта: minX, minZ, 1/размер, узлов", Vector) = (-200, -200, 0.0025, 513)
        _Depths ("Глубина м: прозрачна до, тёмная с, кромка; снимок кадра есть", Vector) = (0.3, 3.6, 0.03, 0)
        _Opacity ("Непрозрачность: у берега, на глубине", Vector) = (0.02, 0.9, 0, 0)
        _Shallow ("У берега", Color) = (0.5, 0.9, 0.85, 1)
        _Deep ("На глубине", Color) = (0.12, 0.42, 0.66, 1)
        _MurkShallow ("Болото: у берега", Color) = (0.53, 0.63, 0.42, 1)
        _MurkDeep ("Болото: на глубине", Color) = (0.24, 0.35, 0.16, 1)
        _Foam ("Пена", Color) = (1, 1, 1, 1)
        _FoamParams ("Пена: ширина м, сила; сдвиг дна м; сетка на дне", Vector) = (0.26, 0.9, 0.55, 0.45)
        _Ripple ("Рябь: размер м, скорость, сила; блёстки", Vector) = (3.5, 0.6, 0.14, 0.9)
        _Reflect ("Отражение: сила, взгляд сверху, степень, рябь", Vector) = (0.85, 0.04, 4, 0.2)
        _Trace ("Луч отражения: шагов, метров; мелочь до, м", Vector) = (32, 140, 120, 0)
        _Zenith ("Небо: зенит", Color) = (0.31, 0.6, 0.91, 1)
        _Horizon ("Небо: горизонт", Color) = (0.81, 0.91, 1, 1)
        _CloudColor ("Облака", Color) = (1, 1, 1, 1)
        _Clouds ("Облака: доля, мягкость, крупность, ветер", Vector) = (0, 0.18, 1.6, 0.008)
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
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH
            #pragma multi_compile_fog
            #include "OpenFWToon.hlsl"
            #include "WaterMath.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

            TEXTURE2D(_HeightMap);
            TEXTURE2D(_WaterMap); SAMPLER(sampler_WaterMap);
            CBUFFER_START(UnityPerMaterial)
                float4 _GroundRect;
                float4 _Depths;
                float4 _Opacity;
                half4 _Shallow;
                half4 _Deep;
                half4 _MurkShallow;
                half4 _MurkDeep;
                half4 _Foam;
                float4 _FoamParams;
                float4 _Ripple;
                float4 _Reflect;
                float4 _Trace;
                half4 _Zenith;
                half4 _Horizon;
                half4 _CloudColor;
                float4 _Clouds;
            CBUFFER_END

            // Высота земли: четыре соседних узла и свой расчёт долей. Узел карты — это центр пикселя, и фильтрация
            // float-текстуры есть не на всякой видеокарте (иначе кромка воды идёт ступеньками).
            float OpenFWGround(float2 uv)
            {
                float last = _GroundRect.w - 1.0;
                float2 t = clamp(uv, 0.0, 1.0) * last;
                int2 a = (int2)floor(t);
                int2 b = min(a + 1, (int2)last);
                float2 f = t - floor(t);
                float h00 = LOAD_TEXTURE2D(_HeightMap, a).r;
                float h10 = LOAD_TEXTURE2D(_HeightMap, int2(b.x, a.y)).r;
                float h01 = LOAD_TEXTURE2D(_HeightMap, int2(a.x, b.y)).r;
                float h11 = LOAD_TEXTURE2D(_HeightMap, b).r;
                return lerp(lerp(h00, h10, f.x), lerp(h01, h11, f.x), f.y);
            }

            // Расстояние вдоль взгляда до того, что нарисовано в точке экрана, м.
            float EyeDepthAt(float2 screen)
            {
                float2 pixel = saturate(screen) * (_ScaledScreenParams.xy - 1.0);
                return LinearEyeDepth(LoadSceneDepth((uint2)pixel), _ZBufferParams);
            }

            // Точка мира → место на экране (xy, 0..1) и расстояние вдоль взгляда (z).
            float3 ToScreen(float3 positionWS)
            {
                float4 clipPos = TransformWorldToHClip(positionWS);
                return float3(ComputeNormalizedDeviceCoordinates(positionWS, UNITY_MATRIX_VP), clipPos.w);
            }

            half4 _OpenFWWaterTone; // время суток (DayNight): на что умножается цвет самой воды, днём белый

            // Небо по направлению — как SkyGradient, но без диска солнца: блик солнца вода считает сама.
            half3 WaterSky(float3 dir)
            {
                half3 col = lerp(_Horizon.rgb, _Zenith.rgb, pow(saturate(dir.y), 0.6));
                if (_Clouds.x > 0.001 && dir.y > 0.0)
                {
                    float2 p = dir.xz / (dir.y + 0.15) * _Clouds.z + _Time.y * _Clouds.w * float2(1.0, 0.35);
                    float cover = 1.0 - _Clouds.x;
                    float cloud = smoothstep(cover - _Clouds.y, cover + _Clouds.y, OpenFWFbm(p));
                    col = lerp(col, _CloudColor.rgb, cloud * 0.7 * smoothstep(0.02, 0.2, dir.y));
                }
                return col;
            }

            // Отражение того, что есть на экране: rgb — цвет, a — нашлось ли (к краю экрана и к концу луча тает).
            half4 WaterTrace(float3 from, float3 dir, float jitter)
            {
                int steps = (int)_Trace.x;
                if (steps < 1) return half4(0, 0, 0, 0);
                float reach = _Trace.y;
                float before = 0.0;
                float3 hit = float3(0, 0, 0);
                float found = 0.0;
                [loop] for (int k = 0; k < steps; k++)
                {
                    // Шаг растёт с расстоянием: у воды подробно, вдали крупно.
                    float s = (k + jitter) / steps;
                    float path = reach * s * s + 0.15;
                    float3 at = ToScreen(from + dir * path);
                    if (at.z <= 0.0 || any(at.xy < 0.0) || any(at.xy > 1.0)) break;
                    float gap = at.z - EyeDepthAt(at.xy);
                    if (gap > 0.0)
                    {
                        // Луч зашёл за что-то: делим последний шаг пополам, пока не найдём поверхность.
                        float a = before;
                        float b = path;
                        float left = gap;
                        [loop] for (int j = 0; j < 6; j++)
                        {
                            float mid = (a + b) * 0.5;
                            float3 m = ToScreen(from + dir * mid);
                            float g = m.z - EyeDepthAt(m.xy);
                            if (g > 0.0)
                            {
                                b = mid;
                                left = g;
                            }
                            else a = mid;
                        }
                        // Далеко позади — значит луч прошёл за травинкой или стволом перед водой, а не упёрся в берег: идём дальше.
                        if (left < 0.5 + (b - a) + at.z * 0.07)
                        {
                            hit = ToScreen(from + dir * b);
                            found = 1.0 - smoothstep(0.80, 1.0, s);
                            break;
                        }
                    }
                    before = path;
                }
                if (found <= 0.0) return half4(0, 0, 0, 0);
                float2 side = smoothstep(0.0, 0.03, hit.xy) * smoothstep(0.0, 0.03, 1.0 - hit.xy);
                return half4(SampleSceneColor(hit.xy), found * side.x * side.y);
            }

            struct Attributes
            {
                float4 positionOS : POSITION;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float eye : TEXCOORD1; // расстояние вдоль взгляда, м
                float fog : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.eye = o.positionCS.w;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float2 uv = (i.positionWS.xz - _GroundRect.xy) * _GroundRect.z;
                float depth = i.positionWS.y - OpenFWGround(uv);
                clip(depth); // гладь над сушей не рисуется
                // На обрыве сетка тянет гладь скатом от ручья к чаше: там падает водопад, ската не рисуем.
                float3 lean = cross(ddx(i.positionWS), ddy(i.positionWS));
                clip(abs(lean.y) - 0.9 * length(lean));

                // Координаты области, как в песочнице: x на восток, z на юг от северо-западного угла (в Unity z — на север).
                float2 p = float2(uv.x, 1.0 - uv.y) / _GroundRect.z;
                float2 cell = (float2(uv.x, 1.0 - uv.y) * (_GroundRect.w - 1.0) + 0.5) / _GroundRect.w;
                float4 map = SAMPLE_TEXTURE2D(_WaterMap, sampler_WaterMap, cell);
                float t = _Time.y;
                float2 flow = WtFlow(map);
                float churn = WtChurn(map);
                float murk = WtMurk(map);
                float shore = min(WtShore(map), depth / 0.12);

                float3 toEye = GetCameraPositionWS() - i.positionWS;
                float away = length(toEye);
                float3 view = toEye / away;
                float fine = 1.0 - smoothstep(_Trace.z * 0.35, _Trace.z, away);
                float2 slope = WtRipple(p, flow, t, _Ripple.x, _Ripple.y, fine);
                slope *= WtPower(_Ripple.z, depth, churn, length(flow), away);
                float3 n = normalize(float3(-slope.x, 1.0, slope.y));
                float ndv = saturate(dot(n, view));

                Light light;
                half lit = OpenFWLitAmount(float3(0, 1, 0), i.positionWS, light);
                float3 sun = light.color * (0.5 * lit);
                float3 lamp = OpenFWToonShade(half3(1, 1, 1), float3(0, 1, 0), i.positionWS, 0.0);

                // Сквозь воду: снимок кадра, сдвинутый рябью. Сдвиг не должен захватить то, что стоит перед водой.
                float2 screen = GetNormalizedScreenSpaceUV(i.positionCS);
                float eye = i.eye;
                float3 through = float3(0, 0, 0);
                float stone = 0.0;
                if (_Depths.w > 0.5)
                {
                    float2 shift = float2(slope.x, slope.y) * _FoamParams.z * min(depth, 1.5) / max(away, 1.0);
                    float2 bent = saturate(screen + shift);
                    if (EyeDepthAt(bent) < eye) bent = screen;
                    through = SampleSceneColor(bent);
                    // Что-то торчит из дна у самой глади (камень, свая, герой) — вокруг него пена.
                    float seen = EyeDepthAt(screen);
                    float under = max(seen - eye, 0.0) / max(eye, 0.01) * toEye.y;
                    float solid = step(0.35, depth - under);
                    stone = solid * (1.0 - smoothstep(0.05, 0.16 + 0.10 * WtNoise(p * 2.6 + float2(t * 0.4, -t * 0.3)).x, under));
                }

                float3 ray = reflect(-view, n);
                ray.y = abs(ray.y);
                float3 mirror = WaterSky(ray);
                float deep = WtDeep(depth, _Depths.y);
                float3 shallow = lerp(_Shallow.rgb, _MurkShallow.rgb, murk) * _OpenFWWaterTone.rgb;
                float3 body = lerp(shallow, lerp(_Deep.rgb, _MurkDeep.rgb, murk) * _OpenFWWaterTone.rgb, deep);
                float2 toSun = float2(light.direction.x, -light.direction.z);
                body *= lamp * WtCrest(slope, toSun);
                float veil = lerp(_Opacity.x, _Opacity.y, max(WtVeil(depth, _Depths.x, _Depths.y), murk * 0.55));
                float fres = WtFresnel(ndv, _Reflect.y, _Reflect.z, depth) * _Reflect.x;
                if (_Depths.w > 0.5 && fres > 0.02)
                {
                    // Луч по слабой ряби: сильная рвёт отражение на полосы.
                    float3 soft = normalize(float3(-slope.x * _Reflect.w * 0.5, 1.0, slope.y * _Reflect.w * 0.5));
                    float3 dir = reflect(-view, soft);
                    dir.y = max(dir.y, 0.02);
                    half4 shot = WaterTrace(i.positionWS, normalize(dir), 0.5 + 0.5 * WtHash(i.positionCS.xy));
                    mirror = lerp(mirror, shot.rgb, shot.a);
                }

                float3 h = normalize(light.direction + view);
                float ndh = saturate(dot(n, h));
                float glow = pow(ndh, 90.0) * 0.35;
                float spark = WtSparkle(p, t, pow(ndh, 26.0), away) * _Ripple.w * lit;
                float net = WtNet(p, t, depth, murk, fine) * _FoamParams.w;

                float width = _FoamParams.x * (1.0 + away * 0.012);
                float foam = WtShoreFoam(p, shore, t, width, 1.0 - 0.75 * saturate(length(flow) * 1.4));
                foam = max(max(foam, WtChurnFoam(p, flow, churn, t)), stone);
                foam *= _FoamParams.y * (1.0 - 0.65 * murk);
                float3 foamColor = _Foam.rgb * lamp;

                float edge = WtEdge(p, t, depth, _Depths.z);
                if (_Depths.w < 0.5)
                {
                    // Снимка кадра нет: дно видно обычной прозрачностью.
                    float3 flat = WtCompose(body, mirror, body, float3(1, 1, 1), 1.0, fres, sun, net, glow, spark, foam, foamColor);
                    float alpha = 1.0 - (1.0 - veil) * (1.0 - fres) * (1.0 - foam);
                    return half4(MixFog(flat, i.fog), edge * alpha);
                }
                through *= WtTint(shallow, depth);
                float3 col = WtCompose(through, mirror, body, shallow, veil, fres, sun, net, glow, spark, foam, foamColor);
                return half4(MixFog(col, i.fog), edge);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
