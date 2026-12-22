// Натуральные тропинки (PathBuilder): лента поверх земли. Цвет и прозрачность — из цвета вершин (src/world/paths.ts:
// середина — утоптанная земля, колеи темнее, край прозрачный и уходит в траву). Свет — ступенькой, как у земли.
// С рисунком земли (data/ground.json, OpenFWGround.hlsl) край и середина — клочьями травы, на дороге камешки, трещины
// и колеи с глубиной; место точки на дороге — в uv0 (paths.ts → PathRibbon.road). Без него — цвет вершин, как раньше.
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
        _RoadCenter ("Дорога", Color) = (0.702, 0.604, 0.431, 1)
        _RoadWorn ("Вытоптано", Color) = (0.788, 0.741, 0.635, 1)
        _RoadRut ("Колея", Color) = (0.541, 0.42, 0.29, 1)
        _RoadEdge ("Сухая кромка", Color) = (0.604, 0.604, 0.322, 1)
        [NoScaleOffset] _MeadowDetail ("Рисунок луга", 2D) = "linearGrey" {}
        [NoScaleOffset] _EarthDetail ("Рисунок утоптанной земли", 2D) = "linearGrey" {}
        [NoScaleOffset] _GroundNoise ("Шум пятен и клочьев", 2D) = "linearGrey" {}
        _DetailTile ("Рисунок: луг м, земля м, контраст луга, земли", Vector) = (2.8, 2.6, 1, 1.15)
        _DetailMacro ("Средний план: луг, земля; z — рисунок включён", Vector) = (0.5, 0.35, 0, 0)
        _DetailRelief ("Рельеф: наклон, свет, тень", Vector) = (0.75, 0.16, 0.5, 0)
        _MeadowDark ("Луг темнее, раз", Vector) = (1, 1, 1, 1)
        _MeadowLight ("Луг светлее, раз", Vector) = (1, 1, 1, 1)
        _EarthDark ("Земля темнее, раз", Vector) = (1, 1, 1, 1)
        _EarthLight ("Земля светлее, раз", Vector) = (1, 1, 1, 1)
        _ReliefShadow ("Тень рельефа", Color) = (0.655, 0.659, 0.859, 1)
        _Stone ("Камешки", Color) = (0.69, 0.678, 0.651, 1)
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
            #include "OpenFWGround.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Grain;
                float4 _GroundRect;
                float4 _RoadGrass;
                float4 _RoadShape;
                float4 _RoadBorder;
                float4 _RoadMiddle;
                half4 _RoadCenter;
                half4 _RoadWorn;
                half4 _RoadRut;
                half4 _RoadEdge;
                OPENFW_GROUND_FIELDS
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                half4 color : COLOR;
                float4 road : TEXCOORD0; // e — м от края, q — м от колеи, вбок от середины по x и z области
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                half4 color : COLOR;
                float fog : TEXCOORD2;
                float4 road : TEXCOORD3;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.color = v.color;
                o.road = v.road;
                o.fog = ComputeFogFactor(o.positionCS.z);
                return o;
            }

            // Наклон колеи: плавный жёлоб с валиками снаружи.
            float RutSlope(float q, float halfW, float depth)
            {
                float a = abs(q);
                float inside = depth * PI / halfW * 0.5 * sin(PI * a / halfW);
                float bank = depth * 0.21 * PI * sin(2.0 * PI * (a - halfW) / (halfW * 1.2));
                return sign(q) * (a < halfW ? inside : a < halfW * 2.2 ? bank : 0.0);
            }

            // Дорога вблизи: цвет и непрозрачность. p, n, sun — в координатах области.
            float4 RoadColor(float4 road, float2 p, float3 n, float3 sun)
            {
                float px = sqrt(length(ddx(p)) * length(ddy(p)));
                float4 broad = SAMPLE_TEXTURE2D(_GroundNoise, sampler_GroundNoise, p / 72.0);
                float4 clump = SAMPLE_TEXTURE2D(_GroundNoise, sampler_GroundNoise, p / 14.0);
                float4 fray = SAMPLE_TEXTURE2D(_GroundNoise, sampler_GroundNoise, p / 4.6);
                float blade = SAMPLE_TEXTURE2D(_MeadowDetail, sampler_MeadowDetail, p / _DetailTile.x).w;
                float ruts = road.y < 5.0 ? 1.0 : 0.0;
                // Маска травы, м: больше нуля — трава (клочья у края и полоса между колеями).
                float wobble = (fray.y - 0.5) * _RoadGrass.z + (blade - 0.5) * _RoadGrass.w;
                float side = road.x + _RoadGrass.x + (clump.x - 0.5) * _RoadGrass.y + wobble;
                float middle = -road.y - _RoadMiddle.x + min(0.0, (broad.z - 1.0 + _RoadMiddle.y) * 1.6) + wobble * 0.7;
                float g = max(side, ruts > 0.5 ? middle : -9.0);
                float soft = max(_RoadShape.x, px);
                float alpha = 1.0 - smoothstep(-soft, soft, g);

                float4 d = OpenFWGroundDetail(TEXTURE2D_ARGS(_EarthDetail, sampler_EarthDetail), p, _DetailTile.y, _DetailMacro.y, broad.x);
                float wear = ruts * lerp(0.5, 1.0, smoothstep(0.3, 0.65, broad.y));
                float q = road.y + (clump.y - 0.5) * 0.16 + (fray.z - 0.5) * 0.14;
                float inRut = (1.0 - smoothstep(_RoadShape.y * 0.55, _RoadShape.y * 1.05, abs(q))) * wear;
                float3 rgb = lerp(_RoadCenter.rgb, _RoadWorn.rgb, smoothstep(0.4, 0.7, clump.z) * 0.6);
                rgb = lerp(rgb, _RoadRut.rgb, inRut * _RoadShape.w);
                rgb = lerp(rgb, _RoadEdge.rgb, smoothstep(-_RoadBorder.z, 0.0, g) * _RoadBorder.w);
                rgb = OpenFWGroundTint(rgb, d.z, _DetailTile.w, _EarthDark.rgb, _EarthLight.rgb);
                rgb = lerp(rgb, _Stone.rgb * (1.0 + d.z), OpenFWGroundStone(d.w) * 0.85);
                float slope = -RutSlope(q, _RoadShape.y, _RoadShape.z) * wear;
                rgb = OpenFWGroundRelief(rgb, d.xy + slope * road.zw, n, sun, _DetailRelief.xyz, _ReliefShadow.rgb);
                // Тень травы на земле у самого края клочьев.
                float under = (1.0 - smoothstep(0.0, _RoadBorder.x, -g)) * _RoadBorder.y;
                return float4(rgb * lerp(float3(1, 1, 1), _ReliefShadow.rgb, under), alpha);
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float3 n = normalize(i.normalWS);
                if (_DetailMacro.z > 0.5)
                {
                    float4 r = RoadColor(i.road, OpenFWAreaPoint(i.positionWS, _GroundRect), OpenFWAreaDir(n), OpenFWAreaDir(GetMainLight().direction));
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
