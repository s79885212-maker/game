// Вид воина без движка (Runtime/Core/World/StrikeLook.cs): ярость (перенос web/rage.js) и дуга взмаха (web/scene.js → slashTrail).
// Эталона в golden нет — это показ, а не правила; проверяем формы и числа на настоящем warrior.json.

using System;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class StrikeLookTests
    {
        private WarriorParams _w;
        private RageLook Look => _w.Inner.Look;

        [OneTimeSetUp]
        public void Load() => _w = WorldData.LoadWarrior(DataFiles.FromFolder(Golden.DataDir));

        [Test]
        public void Rage_IsHidden_UntilSet_AndCostsNothing()
        {
            var rage = new RageGlow(Look);
            Assert.That(rage.Embers, Is.EqualTo(Look.Embers));
            Assert.That(rage.Step(0, 0.016).Visible, Is.False);
            Assert.That(rage.X.All(x => x == 0), Is.True, "угли не считаются, пока ярость выключена");
        }

        [Test]
        public void Rage_GrowsSmoothly_CapsAtMaxGlow_ThenFadesOut()
        {
            var rage = new RageGlow(Look);
            rage.Set(100);
            double last = 0, t = 0;
            for (int i = 0; i < 400; i++)
            {
                RageFrame f = rage.Step(t += 0.016, 0.016);
                Assert.That(f.Visible, Is.True);
                Assert.That(f.Level, Is.GreaterThanOrEqualTo(last - 1e-12), "разгорается без скачков вниз");
                Assert.That(f.Level, Is.LessThanOrEqualTo(Look.MaxGlow + 1e-9));
                last = f.Level;
            }
            Assert.That(last, Is.EqualTo(Look.MaxGlow).Within(0.01), "сила выше предела упирается в maxGlow");

            rage.Set(0);
            RageFrame g = default(RageFrame);
            for (int i = 0; i < 600 && rage.Visible; i++) g = rage.Step(t += 0.016, 0.016);
            Assert.That(rage.Visible, Is.False, "погасла");
            Assert.That(g.Visible, Is.False);
        }

        [Test]
        public void Rage_Frame_UsesLookNumbers_AndEmbersStayInTheAura()
        {
            var rage = new RageGlow(Look, 7);
            rage.Set(1);
            RageFrame f = default(RageFrame);
            double t = 0;
            for (int i = 0; i < 300; i++) f = rage.Step(t += 0.016, 0.016);
            Assert.That(f.AuraOpacity, Is.LessThanOrEqualTo(Look.Aura * Look.MaxGlow + 1e-9));
            Assert.That(f.RingOpacity, Is.EqualTo(f.AuraOpacity * 1.4).Within(1e-9));
            Assert.That(f.EmberOpacity, Is.InRange(0, 1));
            for (int i = 0; i < rage.Embers; i++)
            {
                Assert.That(Math.Sqrt(rage.X[i] * rage.X[i] + rage.Z[i] * rage.Z[i]), Is.LessThanOrEqualTo(Look.Radius + 1e-9), "уголь в пределах ауры");
                Assert.That(rage.Y[i], Is.InRange(0, Look.Height));
            }
        }

        [Test]
        public void Rage_SameSeed_SameEmbers()
        {
            RageGlow a = new RageGlow(Look, 5), b = new RageGlow(Look, 5), c = new RageGlow(Look, 6);
            foreach (var r in new[] { a, b, c }) { r.Set(1); r.Step(1, 0.016); }
            Assert.That(a.X, Is.EqualTo(b.X));
            Assert.That(a.X, Is.Not.EqualTo(c.X));
        }

        [Test]
        public void AuraShade_IsBrightAtFeet_AndDarkAtTop()
        {
            Assert.That(RageGlow.AuraShade(0), Is.EqualTo(1));
            Assert.That(RageGlow.AuraShade(1), Is.EqualTo(0).Within(1e-12));
            Assert.That(RageGlow.AuraShade(0.3), Is.GreaterThan(RageGlow.AuraShade(0.7)));
        }

        [Test]
        public void Slash_RingIsSymmetric_AndBetweenFromAndTo()
        {
            SlashLook look = _w.Slash;
            var ring = SlashShape.Ring(look, 2.4, 100);
            Assert.That(ring.Count, Is.EqualTo(look.Segments + 1));
            foreach (var p in ring)
            {
                Assert.That(Math.Sqrt(p.InX * p.InX + p.InZ * p.InZ), Is.EqualTo(2.4 * look.From).Within(1e-9));
                Assert.That(Math.Sqrt(p.OutX * p.OutX + p.OutZ * p.OutZ), Is.EqualTo(2.4 * look.To).Within(1e-9));
            }
            Assert.That(ring.First().OutX, Is.EqualTo(-ring.Last().OutX).Within(1e-9), "края — по обе стороны от направления удара");
            Assert.That(ring.First().OutZ, Is.EqualTo(ring.Last().OutZ).Within(1e-9));
            var mid = ring[ring.Count / 2];
            Assert.That(mid.OutX, Is.EqualTo(0).Within(1e-9), "середина дуги — прямо вперёд");
            Assert.That(mid.OutZ, Is.GreaterThan(0));
        }

        [Test]
        public void Slash_FullCircle_IsDrawnWithoutSeam()
        {
            var ring = SlashShape.Ring(_w.Slash, 2, 360);
            var first = ring.First();
            var last = ring.Last();
            Assert.That(Math.Abs(first.OutX - last.OutX), Is.GreaterThan(0), "359°, а не 360: края не склеены");
            Assert.That(ring.Max(p => p.OutZ), Is.EqualTo(2 * _w.Slash.To).Within(1e-6));
            Assert.That(ring.Min(p => p.OutZ), Is.LessThan(0), "кольцо заходит за спину");
        }

        [Test]
        public void Slash_Color_EnchantFirst_ThenGlow_ThenDefault()
        {
            SlashLook look = _w.Slash;
            Assert.That(SlashShape.Color("#112233", "#445566", look), Is.EqualTo("#112233"));
            Assert.That(SlashShape.Color(null, "#445566", look), Is.EqualTo("#445566"));
            Assert.That(SlashShape.Color(null, null, look), Is.EqualTo(look.Color));
        }

        [Test]
        public void Fade_GoesLinearlyToZero()
        {
            Assert.That(SlashShape.Fade(0.7, 0), Is.EqualTo(0.7));
            Assert.That(SlashShape.Fade(0.7, 0.5), Is.EqualTo(0.35).Within(1e-12));
            Assert.That(SlashShape.Fade(0.7, 2), Is.EqualTo(0));
        }
    }
}
