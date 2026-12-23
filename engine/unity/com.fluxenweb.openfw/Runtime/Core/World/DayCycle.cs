// Смена дня и ночи: общие часы мира и свет по часу — перенос src/world/daycycle.ts один к одному (правила меняются сначала там).
// Числа — data/daycycle.json; чего нет в фазе, то из data/look.json (ясный день — эталон). Проверку данных делает npm run terrain.
// Сверка с эталоном — build/golden/day.json (npm run golden:day), тест DayGoldenTests.
//
// Цвета — { r, g, b } 0..1 в sRGB. Направления — к светилу, в осях области: x на восток, y вверх, z на юг.

using System;
using System.Collections.Generic;
using System.Globalization;
using OpenFW.Core;

namespace OpenFW.World
{
    /// <summary>Огонь, освещающий землю вокруг: фонарь, костёр (daycycle.json → lamps.kinds).</summary>
    public sealed class LampKind
    {
        public string Color;
        public double Height, Reach, Power, Flicker;
    }

    /// <summary>data/daycycle.json вместе с нужными числами look.json.</summary>
    public sealed class DayParams
    {
        public double DayMinutes, NightBrightness, StartHour;
        public double[] Dawn, Dusk;
        public double MinElevation, Fade, SunSize, MoonElevation, MoonSize;
        public string MoonColor;
        public double LampsOn;
        public int LampsMax;
        public readonly Dictionary<string, LampKind> Lamps = new Dictionary<string, LampKind>();
        public readonly List<DayPhase> Phases = new List<DayPhase>();
        /// <summary>Солнце ясного дня: высота и азимут из look.json, градусы.</summary>
        public double LookElevation, LookAzimuth;
        /// <summary>Множитель света look.json → toon.lightColor, sRGB.</summary>
        public double[] ToonLight;

        public static DayParams FromJson(Json day, Json look)
        {
            var p = new DayParams
            {
                DayMinutes = JsonGet.Num(day["dayMinutes"]),
                NightBrightness = JsonGet.Num(day["nightBrightness"]),
                StartHour = JsonGet.Num(day["startHour"]),
                Dawn = Pair(day["dawn"]),
                Dusk = Pair(day["dusk"]),
                MinElevation = JsonGet.Num(day["sun"]["minElevation"]),
                Fade = JsonGet.Num(day["sun"]["fade"]),
                SunSize = JsonGet.Num(day["sun"]["disk"]["size"]),
                MoonElevation = JsonGet.Num(day["moon"]["elevation"]),
                MoonSize = JsonGet.Num(day["moon"]["disk"]["size"]),
                MoonColor = day["moon"]["disk"]["color"].AsString,
                LampsOn = JsonGet.Num(day["lamps"]["on"]),
                LampsMax = (int)JsonGet.Num(day["lamps"]["max"]),
                LookElevation = JsonGet.Num(look["sun"]["elevation"]),
                LookAzimuth = JsonGet.Num(look["sun"]["azimuth"]),
                ToonLight = DayCycle.HexRgb(look["toon"]["lightColor"].AsString),
            };
            foreach (var kv in day["lamps"]["kinds"].Entries)
            {
                p.Lamps[kv.Key] = new LampKind
                {
                    Color = kv.Value["color"].AsString,
                    Height = JsonGet.Num(kv.Value["height"]),
                    Reach = JsonGet.Num(kv.Value["reach"]),
                    Power = JsonGet.Num(kv.Value["power"]),
                    Flicker = JsonGet.Num(kv.Value["flicker"]),
                };
            }
            foreach (var f in day["phases"].Items) p.Phases.Add(DayPhase.FromJson(f, look, p.NightBrightness));
            return p;
        }

        private static double[] Pair(Json j) => new[] { JsonGet.Num(j[0]), JsonGet.Num(j[1]) };
    }

    /// <summary>Фаза со всеми числами: свои или из look.json.</summary>
    public sealed class DayPhase
    {
        public string Id;
        public double From, To, Intensity, Ambient, Rim, Near, Far, Stars, Glow;
        public double[] Light, Shadow, Zenith, Horizon, Fog, Cloud, CloudShade, Water;

        public static DayPhase FromJson(Json f, Json look, double nightBrightness)
        {
            string id = f["id"].AsString;
            // Яркость ночи — множитель света, поэтому считаем в линейном цвете; ярче белого цвет не бывает.
            double k = id == "night" ? nightBrightness : 1;
            double[] C(Json own, Json day)
            {
                double[] c = DayCycle.HexRgb(own.IsString ? own.AsString : day.AsString);
                if (k != 1) for (int i = 0; i < 3; i++) c[i] = Math.Min(1, DayCycle.ToSrgb(DayCycle.ToLinear(c[i]) * k));
                return c;
            }
            double N(Json own, Json day) => JsonGet.OptNum(own) ?? JsonGet.Num(day);
            return new DayPhase
            {
                Id = id,
                From = JsonGet.Num(f["hours"][0]),
                To = JsonGet.Num(f["hours"][1]),
                Light = DayCycle.HexRgb((f["light"]["color"].IsString ? f["light"]["color"] : look["sun"]["color"]).AsString),
                Intensity = N(f["light"]["intensity"], look["sun"]["intensity"]) * k,
                Shadow = C(f["shadow"], look["toon"]["shadowColor"]),
                Ambient = N(f["ambient"], look["toon"]["ambient"]),
                Rim = N(f["rim"], look["toon"]["rim"]["strength"]),
                Zenith = C(f["sky"]["zenith"], look["sky"]["zenith"]),
                Horizon = C(f["sky"]["horizon"], look["sky"]["horizon"]),
                Fog = C(f["fog"]["color"], look["sky"]["fog"]["color"]),
                Near = N(f["fog"]["near"], look["sky"]["fog"]["near"]),
                Far = N(f["fog"]["far"], look["sky"]["fog"]["far"]),
                Cloud = C(f["clouds"]["color"], look["clouds"]["color"]),
                CloudShade = C(f["clouds"]["shade"], look["clouds"]["shade"]),
                Water = DayCycle.HexRgb(f["water"].IsString ? f["water"].AsString : "#ffffff"),
                Stars = JsonGet.Num(f["stars"]),
                Glow = JsonGet.Num(f["glow"]),
            };
        }
    }

    /// <summary>Вид мира в один час.</summary>
    public sealed class DayLook
    {
        public double Hour;
        /// <summary>Главная фаза сейчас: id.</summary>
        public string Phase = "";
        /// <summary>Насколько сейчас ночь по цвету, 0..1.</summary>
        public double Night;
        /// <summary>Где солнце и луна на небе (могут быть под горизонтом).</summary>
        public readonly double[] Sun = { 0, 1, 0 }, Moon = { 0, 1, 0 };
        /// <summary>Цвет солнца на небе и зарева вокруг него.</summary>
        public readonly double[] SunColor = new double[3];
        /// <summary>Главный свет: светит луна; откуда (не ниже minElevation); цвет; сила; сила света и теней 0..1.</summary>
        public bool ByMoon;
        public readonly double[] LightDir = { 0, 1, 0 }, LightColor = new double[3];
        public double Intensity, Contrast;
        public readonly double[] Shadow = new double[3], Zenith = new double[3], Horizon = new double[3], Fog = new double[3];
        public readonly double[] Cloud = new double[3], CloudShade = new double[3], Water = new double[3];
        public double Ambient, Rim, FogNear, FogFar, Stars, Glow = 1;
    }

    public sealed class DayCycle
    {
        private const double Deg = Math.PI / 180;

        public readonly DayParams Params;
        /// <summary>Час, в который солнце стоит ровно как в look.json: эталон ясного дня.</summary>
        public readonly double ReferenceHour;

        private readonly DayPhase _night;
        private readonly double _rise, _dayLength, _sunUp, _sunSouth, _moonUp, _moonSouth, _minUp;

        public DayCycle(DayParams p)
        {
            Params = p;
            _night = p.Phases.Find(f => f.Id == "night");
            _rise = (p.Dawn[0] + p.Dawn[1]) / 2;
            _dayLength = (p.Dusk[0] + p.Dusk[1]) / 2 - _rise;
            // Путь солнца — круг с востока на запад, наклонённый к югу так, чтобы пройти через место из look.json.
            double[] at = SkyDir(p.LookElevation, p.LookAzimuth);
            double across = Math.Sqrt(at[1] * at[1] + at[2] * at[2]);
            _sunUp = at[1] / across;
            _sunSouth = at[2] / across;
            _moonUp = Math.Sin(p.MoonElevation * Deg);
            _moonSouth = Math.Cos(p.MoonElevation * Deg);
            _minUp = Math.Sin(p.MinElevation * Deg);
            ReferenceHour = WrapHour(_rise + Math.Acos(at[0]) / Math.PI * _dayLength);
        }

        /// <summary>Вид в час hour; пишет в out_, чтобы не создавать объекты каждый кадр.</summary>
        public DayLook At(double hour, DayLook out_ = null)
        {
            DayLook d = out_ ?? new DayLook();
            double h = WrapHour(hour);
            d.Hour = h;

            // Между какими фазами час и насколько вторая уже наступила.
            List<DayPhase> list = Params.Phases;
            DayPhase a = list[list.Count - 1], b = a;
            double k = 0;
            for (int i = 0; i < list.Count; i++)
            {
                DayPhase p = list[i], q = list[(i + 1) % list.Count];
                double hold = WrapHour(p.To - p.From), since = WrapHour(h - p.From), gap = WrapHour(q.From - p.To);
                if (since <= hold)
                {
                    a = b = p;
                    k = 0;
                    break;
                }
                if (since < hold + gap)
                {
                    a = p;
                    b = q;
                    k = Smooth((since - hold) / gap);
                    break;
                }
            }
            d.Phase = k < 0.5 ? a.Id : b.Id;
            d.Night = (a.Id == "night" ? 1 - k : 0) + (b.Id == "night" ? k : 0);

            // Солнце и луна. Ночью солнце идёт под землёй, днём — луна.
            double day = WrapHour(h - _rise);
            double angle = day <= _dayLength ? day / _dayLength * Math.PI : Math.PI + (day - _dayLength) / (24 - _dayLength) * Math.PI;
            Arc(d.Sun, angle, _sunUp, _sunSouth);
            Arc(d.Moon, angle - Math.PI, _moonUp, _moonSouth);
            d.ByMoon = day > _dayLength;
            double[] body = d.ByMoon ? d.Moon : d.Sun;
            // Луна набирает силу вместе с ночью: пока небо закатное, её свет был бы темнее тени.
            d.Contrast = Smooth(Math.Asin(Clamp01(body[1])) / Deg / Params.Fade) * (d.ByMoon ? d.Night : 1);
            // Не ниже minElevation: тот же азимут, но выше.
            double up = Math.Max(body[1], _minUp);
            double flat = Math.Sqrt(body[0] * body[0] + body[2] * body[2]);
            double side = Math.Sqrt(1 - up * up) / (flat > 0 ? flat : 1);
            d.LightDir[0] = body[0] * side;
            d.LightDir[1] = up;
            d.LightDir[2] = body[2] * side;

            Mix(d.SunColor, a.Light, b.Light, k);
            // У луны свой цвет всю ночь; цвета рассвета и заката — это солнце.
            Mix(d.LightColor, d.ByMoon ? _night.Light : a.Light, d.ByMoon ? _night.Light : b.Light, k);
            d.Intensity = d.ByMoon ? _night.Intensity : Mix(a.Intensity, b.Intensity, k);
            Mix(d.Shadow, a.Shadow, b.Shadow, k);
            d.Ambient = Mix(a.Ambient, b.Ambient, k);
            d.Rim = Mix(a.Rim, b.Rim, k);
            Mix(d.Zenith, a.Zenith, b.Zenith, k);
            Mix(d.Horizon, a.Horizon, b.Horizon, k);
            Mix(d.Fog, a.Fog, b.Fog, k);
            d.FogNear = Mix(a.Near, b.Near, k);
            d.FogFar = Mix(a.Far, b.Far, k);
            Mix(d.Cloud, a.Cloud, b.Cloud, k);
            Mix(d.CloudShade, a.CloudShade, b.CloudShade, k);
            Mix(d.Water, a.Water, b.Water, k);
            d.Stars = Mix(a.Stars, b.Stars, k);
            d.Glow = Mix(a.Glow, b.Glow, k);
            return d;
        }

        /// <summary>Сколько света на белой площадке на свету и в тени, линейные r, g, b — как в шейдере OpenFWToon.hlsl.</summary>
        public void WhiteLight(DayLook d, double[] lit, double[] shade)
        {
            for (int i = 0; i < 3; i++)
            {
                double sky = ToLinear(d.Zenith[i]) * d.Ambient, shadow = ToLinear(d.Shadow[i]);
                double sun = ToLinear(d.LightColor[i]) * d.Intensity * ToLinear(Params.ToonLight[i]);
                shade[i] = shadow + sky;
                lit[i] = Mix(shadow, sun, d.Contrast) + sky;
            }
        }

        /// <summary>Который час через seconds секунд после startHour; dayMinutes 0 — время стоит.</summary>
        public static double HourAt(double seconds, double startHour, double dayMinutes) =>
            WrapHour(dayMinutes > 0 ? startHour + seconds / 60 / dayMinutes * 24 : startHour);

        /// <summary>Насколько разгорелись огни у дорог: днём 0, ночью 1.</summary>
        public static double LampsLit(double night, double on) => Smooth((night - on) / Math.Max(1e-6, 1 - on));

        /// <summary>Дрожь пламени: множитель около 1. t — секунды, seed — свой у каждого огня.</summary>
        public static double LampFlicker(double t, double seed, double flicker) =>
            1 + flicker * (0.6 * Math.Sin(t * 7.3 + seed * 5.1) + 0.4 * Math.Sin(t * 12.7 + seed * 9.7));

        public static double WrapHour(double h) => (h % 24 + 24) % 24;
        public static double ToLinear(double c) => c <= 0.04045 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        public static double ToSrgb(double c) => c <= 0.0031308 ? c * 12.92 : 1.055 * Math.Pow(c, 1 / 2.4) - 0.055;

        /// <summary>#rrggbb → 0..1.</summary>
        public static double[] HexRgb(string hex)
        {
            int v = int.Parse(hex.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture);
            return new[] { ((v >> 16) & 255) / 255.0, ((v >> 8) & 255) / 255.0, (v & 255) / 255.0 };
        }

        /// <summary>Направление к точке неба: высота и азимут (0 — север, 90 — восток), градусы.</summary>
        public static double[] SkyDir(double elevation, double azimuth)
        {
            double e = elevation * Deg, a = azimuth * Deg;
            return new[] { Math.Sin(a) * Math.Cos(e), Math.Sin(e), -Math.Cos(a) * Math.Cos(e) };
        }

        private static void Arc(double[] out_, double a, double up, double south)
        {
            out_[0] = Math.Cos(a);
            out_[1] = Math.Sin(a) * up;
            out_[2] = Math.Sin(a) * south;
        }

        private static double Clamp01(double x) => Math.Min(1, Math.Max(0, x));

        private static double Smooth(double x)
        {
            double t = Clamp01(x);
            return t * t * (3 - 2 * t);
        }

        private static double Mix(double a, double b, double k) => a + (b - a) * k;

        private static void Mix(double[] out_, double[] a, double[] b, double k)
        {
            for (int i = 0; i < 3; i++) out_[i] = Mix(a[i], b[i], k);
        }
    }
}
