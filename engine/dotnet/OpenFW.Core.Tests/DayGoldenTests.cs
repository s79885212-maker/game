// Совпадение C#-ядра смены дня и ночи (Runtime/Core/World/DayCycle.cs) с эталоном TypeScript
// (build/golden/day.json, npm run golden:day): солнце, луна, цвета, туман, свет на белой площадке, часы, огни.

using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class DayGoldenTests
    {
        private const double Eps = 1e-9;
        private static Json _golden;

        private static Json G
        {
            get
            {
                if (_golden != null) return _golden;
                var path = System.IO.Path.Combine(Golden.RepoRoot, "build", "golden", "day.json");
                if (!System.IO.File.Exists(path)) Assert.Fail($"Нет {path}. Сначала выгрузите эталон: npm run golden:day");
                return _golden = JsonReader.Parse(System.IO.File.ReadAllText(path));
            }
        }

        private static DayCycle Cycle(double nightBrightness)
        {
            var files = DataFiles.FromFolder(Golden.DataDir);
            Json day = JsonReader.Parse(files.Read("daycycle.json").ToString());
            day.Set("nightBrightness", nightBrightness);
            return new DayCycle(DayParams.FromJson(day, files.Read("look.json")));
        }

        private static void Same(Json want, double[] got, string what)
        {
            for (int i = 0; i < 3; i++) Assert.That(got[i], Is.EqualTo(want[i].AsNumber).Within(Eps), $"{what}[{i}]");
        }

        private static void Same(Json want, double got, string what) => Assert.That(got, Is.EqualTo(want.AsNumber).Within(Eps), what);

        [Test]
        public void EveryHour_MatchesGolden()
        {
            foreach (var s in G["series"].Items)
            {
                DayCycle cycle = Cycle(s["nightBrightness"].AsNumber);
                Same(s["referenceHour"], cycle.ReferenceHour, "час эталона");
                var d = new DayLook();
                double[] lit = new double[3], shade = new double[3];
                foreach (var f in s["frames"].Items)
                {
                    string at = $"ночь ×{s["nightBrightness"].AsNumber}, час {f["at"].AsNumber}: ";
                    Json w = f["look"];
                    cycle.At(f["at"].AsNumber, d);
                    Same(w["hour"], d.Hour, at + "hour");
                    Assert.That(d.Phase, Is.EqualTo(w["phase"].AsString), at + "phase");
                    Same(w["night"], d.Night, at + "night");
                    Same(w["sun"], d.Sun, at + "sun");
                    Same(w["moon"], d.Moon, at + "moon");
                    Same(w["sunColor"], d.SunColor, at + "sunColor");
                    Assert.That(d.ByMoon, Is.EqualTo(w["light"]["moon"].AsBool), at + "light.moon");
                    Same(w["light"]["dir"], d.LightDir, at + "light.dir");
                    Same(w["light"]["color"], d.LightColor, at + "light.color");
                    Same(w["light"]["intensity"], d.Intensity, at + "light.intensity");
                    Same(w["light"]["contrast"], d.Contrast, at + "light.contrast");
                    Same(w["shadow"], d.Shadow, at + "shadow");
                    Same(w["ambient"], d.Ambient, at + "ambient");
                    Same(w["rim"], d.Rim, at + "rim");
                    Same(w["zenith"], d.Zenith, at + "zenith");
                    Same(w["horizon"], d.Horizon, at + "horizon");
                    Same(w["fog"]["color"], d.Fog, at + "fog.color");
                    Same(w["fog"]["near"], d.FogNear, at + "fog.near");
                    Same(w["fog"]["far"], d.FogFar, at + "fog.far");
                    Same(w["clouds"]["color"], d.Cloud, at + "clouds.color");
                    Same(w["clouds"]["shade"], d.CloudShade, at + "clouds.shade");
                    Same(w["water"], d.Water, at + "water");
                    Same(w["stars"], d.Stars, at + "stars");
                    Same(w["glow"], d.Glow, at + "glow");
                    cycle.WhiteLight(d, lit, shade);
                    Same(f["white"]["lit"], lit, at + "lit");
                    Same(f["white"]["shade"], shade, at + "shade");
                }
            }
        }

        [Test]
        public void ClockAndLamps_MatchGolden()
        {
            foreach (var c in G["clock"].Items) Same(c["hour"], DayCycle.HourAt(c["s"].AsNumber, c["start"].AsNumber, c["minutes"].AsNumber), "часы");
            double on = Cycle(1).Params.LampsOn;
            foreach (var l in G["lamps"].Items) Same(l["on"], DayCycle.LampsLit(l["night"].AsNumber, on), "огни");
            foreach (var f in G["flicker"].Items) Same(f["value"], DayCycle.LampFlicker(f["t"].AsNumber, f["seed"].AsNumber, f["k"].AsNumber), "пламя");
        }

        [Test]
        public void ReferenceHour_IsTheClearDayOfLookJson()
        {
            DayCycle cycle = Cycle(1);
            DayLook d = cycle.At(cycle.ReferenceHour);
            Json look = DataFiles.FromFolder(Golden.DataDir).Read("look.json");
            double[] sun = DayCycle.SkyDir(look["sun"]["elevation"].AsNumber, look["sun"]["azimuth"].AsNumber);
            for (int i = 0; i < 3; i++) Assert.That(d.LightDir[i], Is.EqualTo(sun[i]).Within(1e-9));
            Assert.That(d.Intensity, Is.EqualTo(look["sun"]["intensity"].AsNumber).Within(1e-12));
            Assert.That(d.Contrast, Is.EqualTo(1).Within(1e-12));
        }
    }
}
