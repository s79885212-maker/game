// Натуральные тропинки (PathBuilder): лента поверх земли. Цвет и прозрачность — из цвета вершин (src/world/paths.ts:
// середина — утоптанная земля, колеи темнее, край прозрачный и уходит в траву). Свет — ступенькой, как у земли.
// С рисунком земли (data/ground.json, OpenFWGround.hlsl) край и середина — клочьями травы, на дороге камешки, трещины
// и колеи с глубиной, сама дорога утоплена ниже дёрна (луч взгляда ищет дно, луч к солнцу — тень); место точки на дороге — в uv0 и uv1 (paths.ts → PathRibbon.road, turf). Без него — цвет вершин, как раньше.
// Лента лежит в нескольких сантиметрах над землёй; сдвиг глубины (Offset) не даёт земле проступать сквозь неё.
Shader "OpenFW/ToonPath"
{
    Properties
    {
        _Grain ("Зерно: размер м, сила", Vector) = (0.6, 0.12, 0, 0)
        _GroundRect ("Карта: minX, minZ, 1/размер, узлов", Vector) = (-1024, -1024, 0.000488, 1025)
        _RoadGrass ("Трава: сдвиг, клочья, бахрома, травинки, м", Vector) = (0.12, 1, 0.42, 0.26)
        _RoadShape ("Мягкость края м, половина колеи м, глубина м, темнота", Vector) = (0.035, 0.225, 0.045, 0.7)
        _RoadBorder ("Тень у травы: ширина, сила; сухая кромка: ширина, сила", Vector) = (0.2, 0.45, 0.75, 0.4)
        _RoadMiddle ("Трава посередине: от колеи м, сколько", Vector) = (0.2, 0.45, 0, 0)
        _RoadBank ("Ниже дёрна м, ширина обрыва м, трава для тени м, видно до м", Vector) = (0.1, 0.17, 0.13, 45)
        _RoadCenter ("Дорога", Color) = (0.702, 0.604, 0.431, 1)
        _RoadWorn ("Вытоптано", Color) = (0.788, 0.741, 0.635, 1)
        _RoadRut ("Колея", Color) = (0.541, 0.42, 0.29, 1)
        _RoadEdge ("Сухая кромка", Color) = (0.604, 0.604, 0.322, 1)
        [NoScaleOffset] _GroundLayers ("Рисунки слоёв земли", 2DArray) = "" {}
        [NoScaleOffset] _GroundTable ("Числа слоёв", 2D) = "black" {}
        [NoScaleOffset] _GroundNoise ("Шум пятен и клочьев", 2D) = "linearGrey" {}
        _DetailRelief ("Рельеф: наклон, свет, тень; w — рисунок включён", Vector) = (1, 0.14, 0.55, 0)
        _GroundBlend ("Граница: рваность м, ширина; объём до м; трава до м", Vector) = (1.6, 0.35, 40, 38)
        _ReliefShadow ("Тень рельефа", Color) = (0.655, 0.659, 0.859, 1)
        _GroundSky ("Небо в лужах", Color) = (0.812, 0.914, 1, 1)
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
            #include "OpenFWGroundInput.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Grain;
                float4 _GroundRect;
                float4 _RoadGrass;
                float4 _RoadShape;
                float4 _RoadBorder;
                float4 _RoadMiddle;
                float4 _RoadBank;
                half4 _RoadCenter;
                half4 _RoadWorn;
                half4 _RoadRut;
                half4 _RoadEdge;
                OPENFW_GROUND_FIELDS
            CBUFFER_END
            #include "OpenFWGround.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                half4 color : COLOR;
                float4 road : TEXCOORD0; // e — м от края, q — м от колеи, вбок от середины по x и z области
                float turf : TEXCOORD1; // вокруг трава 1 или голая земля 0
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                half4 color : COLOR;
                float fog : TEXCOORD2;
                float4 road : TEXCOORD3;
                float turf : TEXCOORD4;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.color = v.color;
                o.road = v.road;
                o.turf = v.turf;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

// Профиль колеи 0..1: плавный жёлоб, снаружи — выдавленный валик (минус).
            float OpenFWRutProfile(float q, float halfW) {
              float a = abs(q) / halfW;
              return 1.0 - smoothstep(0.25, 1.0, a) - 0.3 * smoothstep(0.9, 1.35, a) * (1.0 - smoothstep(1.45, 2.3, a));
            }

            // Дно дороги в точке p + d: x — глубина под дёрном, м (минус — трава над ним), y — маска травы, м (плюс — трава),
            // z — насколько утоплено 0..1, w — колея. road — e, q и вбок по x и z; turf — вокруг трава 1 или голая земля 0
            // (в городе ни обрыва, ни травы посередине); near — вблизи 1, вдали дорога плоская.
            float4 OpenFWRoadFloor(float4 road, float turf, float2 p, float2 d, float px, float near) {
              bool ruts = road.y < 5.0;
              float side = dot(d, road.zw);
              float e = road.x + side, q = road.y + (ruts ? side : 0.0);
              float4 broad = OpenFWGroundNoise(p + d, 72.0, px), clump = OpenFWGroundNoise(p + d, 14.0, px), fray = OpenFWGroundNoise(p + d, 4.6, px);
              float wobble = (fray.y - 0.5) * _RoadGrass.z;
              float edge = e + _RoadGrass.x + (clump.x - 0.5) * _RoadGrass.y + wobble;
              float inner = q + (1.0 - turf) * 9.0;
              float middle = -inner - _RoadMiddle.x + min(0.0, (broad.z - 1.0 + _RoadMiddle.y) * 1.6) + wobble * 0.7;
              float g = max(edge, inner > 5.0 ? -9.0 : middle);
              float sunk = smoothstep(0.0, lerp(0.4, _RoadBank.y, turf), -g);
              float wear = ruts ? lerp(0.6, 1.0, smoothstep(0.35, 0.6, broad.y)) : 0.0;
              float inRut = ruts ? OpenFWRutProfile(q + (clump.y - 0.5) * 0.14 + (fray.z - 0.5) * 0.1, _RoadShape.y) * wear : 0.0;
              float depth = sunk * (_RoadBank.x * turf + _RoadShape.z * inRut + (fray.x - 0.5) * 0.03) - smoothstep(0.0, 0.3, g) * _RoadBank.z * turf;
              return float4(depth * near, g, sunk, inRut);
            }

            // Дорога вблизи: цвет и непрозрачность. Лента лежит на уровне дёрна, луч взгляда (view — от глаза к точке)
            // идёт сквозь неё до дна; к солнцу — второй луч, за тенью от дёрна, травы и края колеи.
            float4 OpenFWRoadColor(float4 road, float turf, float2 p, float3 n, float3 sun, float3 view, float dist) {
              float2 gx = ddx(p), gy = ddy(p);
              float px = sqrt(length(gx) * length(gy));
              float near = 1.0 - smoothstep(_RoadBank.w * 0.6, _RoadBank.w, dist);
              OpenFWGroundLayer earth = OpenFWGroundRow(OPENFW_LAYER_EARTH);
              float grassTile = OpenFWGroundCell(OPENFW_LAYER_MEADOW, 0).x;
              float4 top = OpenFWRoadFloor(road, turf, p, float2(0.0, 0.0), px, near);
              float blade = OpenFWGroundTexel(OPENFW_LAYER_MEADOW, p / grassTile, gx / grassTile, gy / grassTile).w;
              float soft = max(lerp(0.35, _RoadShape.x, turf), px);
              float alpha = 1.0 - smoothstep(-soft, soft, top.y + (blade - 0.5) * _RoadGrass.w * turf);

              float2 d = float2(0.0, 0.0);
              float4 hit = top;
              if (near > 0.0) {
                float2 slide = view.xz / max(0.16, -view.y);
                float deepest = (_RoadBank.x + _RoadShape.z + 0.015) * near;
                float lo = 0.0, hi = 0.0;
                bool found = false;
                [unroll] for (int k = 1; k <= 6; k++) {
                  if (!found) {
                    float t = deepest * (float)k / 6.0;
                    if (max(0.0, OpenFWRoadFloor(road, turf, p, slide * t, px, near).x) <= t) { found = true; hi = t; } else lo = t;
                  }
                }
                // Дно между двумя шагами — уточняем делением пополам, иначе стенка обрыва идёт ступеньками.
                [unroll] for (int j = 0; j < 4; j++) {
                  float m = (lo + hi) * 0.5;
                  if (max(0.0, OpenFWRoadFloor(road, turf, p, slide * m, px, near).x) > m) lo = m; else hi = m;
                }
                if (found) d = slide * hi;
                hit = OpenFWRoadFloor(road, turf, p, d, px, near);
              }
              float2 h = p + d;
              float flatShade;
              float4 det = OpenFWGroundDetail(OPENFW_LAYER_EARTH, earth, h, gx, gy, 1.0, OpenFWGroundNoise(h, 72.0, px).x, view, sun, 0.0, flatShade);

              float3 rgb = lerp(_RoadCenter.rgb, _RoadWorn.rgb, smoothstep(0.4, 0.7, OpenFWGroundNoise(h, 14.0, px).z) * 0.6);
              rgb = lerp(rgb, _RoadRut.rgb, clamp(hit.w, 0.0, 1.0) * _RoadShape.w);
              rgb = lerp(rgb, _RoadEdge.rgb, smoothstep(-_RoadBorder.z, 0.0, hit.y) * _RoadBorder.w * turf);
              rgb = OpenFWGroundPaint(earth, rgb, det, 0.0, 0.85, view, n);
              // Стенка обрыва под дёрном — сырая тёмная земля.
              rgb = lerp(rgb, _RoadRut.rgb * (0.95 + det.z), smoothstep(0.1, 0.7, (1.0 - hit.z) * near) * 0.8 * turf);

              float low = max(0.0, hit.x), shade = 0.0;
              float2 slope = det.xy;
              if (near > 0.0) {
                float s = 0.035;
                slope.x += clamp((max(0.0, OpenFWRoadFloor(road, turf, p, d + float2(s, 0.0), px, near).x) - low) / s, -0.9, 0.9);
                slope.y += clamp((max(0.0, OpenFWRoadFloor(road, turf, p, d + float2(0.0, s), px, near).x) - low) / s, -0.9, 0.9);
                float rise = low + _RoadBank.z * turf * near;
                float2 run = sun.xz * rise / max(0.2, sun.y);
                [unroll] for (int i = 0; i < 4; i++) {
                  float t = ((float)i + 0.5) / 4.0;
                  shade = max(shade, smoothstep(0.004, 0.035, low - rise * t - OpenFWRoadFloor(road, turf, p, d + run * t, px, near).x));
                }
              }
              rgb = OpenFWGroundRelief(rgb, float3(slope.x, 0.0, slope.y), n, sun, 0.0);
              float under = max(shade, (1.0 - smoothstep(0.0, _RoadBorder.x, -hit.y)) * 0.6 * turf) * _RoadBorder.y;
              return float4(rgb * lerp(float3(1.0, 1.0, 1.0), _ReliefShadow.rgb * 0.8, under), alpha);
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float3 n = normalize(i.normalWS);
                if (_DetailRelief.w > 0.5)
                {
                    float3 toPoint = i.positionWS - _WorldSpaceCameraPos.xyz;
                    float dist = length(toPoint);
                    float4 r = OpenFWRoadColor(i.road, i.turf, OpenFWAreaPoint(i.positionWS, _GroundRect), OpenFWAreaDir(n),
                        OpenFWAreaDir(GetMainLight().direction), OpenFWAreaDir(toPoint / dist), dist);
                    return half4(MixFog(OpenFWToonShade(r.rgb, n, i.positionWS, 0.0), i.fog), r.a);
                }
                // Мелкое зерно утоптанной земли — чтобы вблизи не было гладкой заливки.
                float grain = (OpenFWNoise(i.positionWS.xz / _Grain.x) - 0.5) * _Grain.y;
                half3 albedo = i.color.rgb * (1.0 + grain);
                // Край рваный: прозрачность чуть «шумит», а не идёт ровной полосой.
                half alpha = saturate(i.color.a * (0.85 + 0.3 * OpenFWNoise(i.positionWS.xz * 1.3)));
                half3 col = OpenFWToonShade(albedo, n, i.positionWS, 0.0);
                return half4(MixFog(col, i.fog), alpha);
            }
            ENDHLSL
        }
    }
    FallBack Off
}
