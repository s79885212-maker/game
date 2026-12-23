// Вид призванных существ без движка: чтение data/summons.json, материалы .glb, клипы по поведению существа.

using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class SummonLookTests
    {
        private static readonly double[] Lengths = { 2, 2, 0.6, 0.5, 1, 1.2 };
        private static SummonLook Look() => SummonLook.Create(DataFiles.FromFolder(Golden.DataDir).Read("summons.json"));
        private static Summon Stone() => new Summon { Name = "Голем", Material = "stone", Tags = { "solid" }, Hp = 10, Damage = 3, Speed = 2, Reach = 2, Windup = 0.5, Cooldown = 1, Sight = 20, Follow = 2, Leash = 30, Lasts = 60 };

        [Test]
        public void GameData_EveryModelIsComplete()
        {
            SummonLook l = Look();
            Assert.That(l.Models.Count, Is.EqualTo(6));
            string models = Path.Combine(Golden.DataDir, "..", "art", "models");
            foreach (SummonModelLook m in l.Models.Values)
            {
                foreach (SummonFxSpot f in m.Fx) Assert.That(l.Effects.ContainsKey(f.Effect), m.Id + ": " + f.Effect);
                string file = Path.Combine(models, m.File);
                Dictionary<string, GlbMaterial> mats = GlbInfo.Materials(File.ReadAllBytes(file));
                Assert.That(mats.Keys, Is.EquivalentTo(m.Materials.Keys), m.Id);
                foreach (string s in m.Materials.Values) Assert.That(l.Surfaces[s].IsObject, s);
            }
        }

        [Test]
        public void Glb_GlowKeepsStrengthAboveOne()
        {
            var mats = GlbInfo.Materials(File.ReadAllBytes(Path.Combine(Golden.DataDir, "..", "art", "models", "summons", "stone_golem.glb")));
            Assert.That(Math.Max(mats["golem_eyes"].Glow[0], mats["golem_eyes"].Glow[1]), Is.GreaterThan(5));
            Assert.That(mats["golem_stone"].GlowMap, Is.EqualTo("stone_golem_emission"));
            Assert.That(mats["golem_crystal"].Roughness, Is.EqualTo(0.15).Within(1e-6));
            Assert.Throws<FormatException>(() => GlbInfo.Materials(System.Text.Encoding.ASCII.GetBytes("version https://git-lfs.github.com/spec/v1")));
        }

        [Test]
        public void Glb_CreaturePaints()
        {
            string file = Path.Combine(Golden.DataDir, "..", "art", "models", "creatures", "deer_lod0.glb");
            if (!File.Exists(file)) Assert.Ignore("нет моделей: npm run models creatures");
            var mats = GlbInfo.Materials(File.ReadAllBytes(file));
            Assert.That(mats["gloss"].Roughness, Is.EqualTo(0.3).Within(1e-6));
            Assert.That(mats["matte"].DoubleSided, Is.False);
            Assert.That(mats["matte_2s"].DoubleSided, Is.True);
        }

        [Test]
        public void Figure_ByMaterialTagsAndIllusion()
        {
            SummonLook l = Look();
            Assert.That(l.ModelOf(Stone()).Id, Is.EqualTo("stone_golem"));
            var earth = new Summon { Material = "earth", Tags = { "heavy" } };
            Assert.That(l.ModelOf(earth), Is.Null);
            Assert.That(l.Parts(earth), Is.SameAs(l.Heavy));
            Assert.That(l.Parts(new Summon { Material = "air" }), Is.SameAs(l.Light));
            Assert.That(l.ModelOf(new Summon { Material = "stone", Illusion = true }), Is.Null);
            Assert.That(l.Parts(new Summon { Material = "stone", Illusion = true }), Is.SameAs(l.Human));
        }

        [Test]
        public void Pose_StrikeLandsWithCoreStrike()
        {
            SummonLook l = Look();
            var allies = new Allies(3);
            var events = new List<AllyEvent>();
            Ally a = allies.Call(Stone(), 0, 0, 0);
            var pose = new SummonPose(Lengths, l.Models["stone_golem"], l);
            var foe = new AllyTarget { Id = "e", X = 0, Z = -8 };
            var targets = new List<AllyTarget> { foe };
            double hit = -1, seen = -1, px = 0, pz = 0;
            bool sawSpawn = false, sawWalk = false, sawWindup = false;
            int steps = 0;
            double fury = 0;
            const double dt = 0.02;
            for (double t = 0; t < 8 && seen < 0; t += dt)
            {
                events.Clear();
                allies.Update(t, dt, 0, 0, targets, events);
                double speed = Geo.Hypot(a.X - px, a.Z - pz) / dt;
                px = a.X;
                pz = a.Z;
                pose.Step(a, t, dt, speed);
                foreach (AllyEvent e in events) if (e.Type == AllyEventType.Strike) hit = t;
                if (pose.Struck) seen = t;
                if (pose.Weight[SummonPose.Walk] > 0.999) Assert.That(pose.Fury, Is.EqualTo(0).Within(1e-3));
                fury = Math.Max(fury, pose.Fury);
                if (pose.Stepped) steps++;
                sawSpawn |= pose.Clip == SummonPose.Spawn;
                sawWalk |= pose.Clip == SummonPose.Walk;
                sawWindup |= pose.Clip == SummonPose.Windup;
                double sum = 0;
                foreach (double w in pose.Weight) sum += w;
                Assert.That(sum, Is.EqualTo(1).Within(1e-9));
            }
            Assert.That(sawSpawn && sawWalk && sawWindup, Is.True);
            Assert.That(fury, Is.EqualTo(1).Within(1e-9));
            Assert.That(steps, Is.GreaterThan(1));
            Assert.That(hit, Is.GreaterThan(0));
            Assert.That(seen, Is.EqualTo(hit).Within(dt * 1.5));
        }

        [Test]
        public void Pose_AppearsAndLeaves()
        {
            SummonLook l = Look();
            Ally a = new Allies(3).Call(Stone(), 0, 0, 10);
            var pose = new SummonPose(Lengths, null, l);
            pose.Step(a, 10, 0.02, 0);
            Assert.That(pose.Appear, Is.EqualTo(0));
            Assert.That(pose.Weight[SummonPose.Spawn], Is.EqualTo(1));
            pose.Step(a, 10.5, 0.02, 0);
            double half = pose.Appear;
            Assert.That(half, Is.InRange(0.3, 0.7));
            // Убили, пока появлялось: дальше только тает.
            a.Mode = AllyMode.Gone;
            pose.Step(a, 10.52, 0.02, 0);
            Assert.That(pose.Appear, Is.LessThanOrEqualTo(half));
            Assert.That(pose.Done, Is.False);
            pose.Step(a, 11.6, 0.02, 0);
            Assert.That(pose.Appear, Is.EqualTo(0));
            Assert.That(pose.Done, Is.True);
        }

        [Test]
        public void Treant_RootLightFollowsRunes()
        {
            SummonLook l = Look();
            SummonModelLook treant = l.ModelOf(new Summon { Material = "wood" });
            Assert.That(treant.Id, Is.EqualTo("treant"));
            Assert.That(treant.Lights.Count, Is.EqualTo(3));
            SummonLightLook roots = treant.Lights.Find(x => x.Runes != null);
            // Волна 0.6 + 0.4 · sin(y · 3 − t · 2); на замахе и ударе — в rage раз ярче.
            Assert.That(roots.Beat(0.7, 1.3, 0), Is.EqualTo(0.6 + 0.4 * Math.Sin(0.7 * 3 - 1.3 * 2)).Within(1e-9));
            Assert.That(roots.Rage, Is.InRange(2, 3));
            Assert.That(roots.Beat(0.7, 1.3, 1), Is.EqualTo(roots.Beat(0.7, 1.3, 0) * roots.Rage).Within(1e-9));
            Assert.That(treant.Lights[0].Beat(0.7, 1.3, 1), Is.EqualTo(1));
        }

        [Test]
        public void Light_FlickersInsideItsDepth()
        {
            SummonLightLook light = Look().Models["lava_golem"].Lights[0];
            double min = 9, max = -9;
            for (double t = 0; t < 20; t += 0.01)
            {
                double p = light.Power(t, 0.3);
                min = Math.Min(min, p);
                max = Math.Max(max, p);
                Assert.That(Math.Abs(light.Sway(t, 0.3, 1)), Is.LessThanOrEqualTo(light.Flicker[2]));
            }
            Assert.That(min, Is.GreaterThanOrEqualTo(1 - light.Flicker[1] - 1e-9));
            Assert.That(max, Is.LessThanOrEqualTo(1 + 1e-9));
            Assert.That(max - min, Is.GreaterThan(light.Flicker[1] * 0.6));
        }
    }
}
