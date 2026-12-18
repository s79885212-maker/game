// Полёт заклинаний и поиск места для героя (Runtime/Core/World/ShotPath.cs, Walker.StandNear): эталона в TypeScript нет
// (в песочнице это часть сцены), поэтому проверяем сами правила на настоящей области из data/.

using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class ShotPathTests
    {
        private const double Hand = 1.3, Range = 40;

        private Area _area;
        private Terrain _t;
        private GroundMagic _ground;
        private ShotPath _shots;
        private Walker _walker;
        private MagicKit _kit;
        private List<Prop> _props;

        [OneTimeSetUp]
        public void Build()
        {
            var files = DataFiles.FromFolder(Golden.DataDir);
            _area = WorldData.LoadArea(files);
            var p = WorldData.LoadTerrainParams(files);
            _t = TerrainGenerator.Generate(_area, p);
            var pp = WorldData.LoadProps(files);
            _props = PropPlacer.Place(_area, _t, pp);
            _kit = MagicKit.Load(files);
            _ground = new GroundMagic(_area, _t, _props, pp, WorldData.LoadEffects(files), _kit.React, new[] { p.ClimbTag });
            _shots = new ShotPath(_t, _ground);
            _walker = new Walker(_area, _t, p, _props, pp, _ground);
        }

        [SetUp]
        public void Reset() => _ground.Reset();

        private AreaPoint Point(string id) => _area.Points.Find(q => q.Id == id);

        /// <summary>Полёт от места From головоломки к её точке на высоте aim над землёй.</summary>
        private ShotEnd Shoot(AreaPoint pt, double aim)
        {
            Vec2 a = pt.Passage.From, b = pt.Pos;
            double y = _shots.Top(a.X, a.Z) + Hand;
            return _shots.Trace(a.X, y, a.Z, b.X - a.X, _shots.Top(b.X, b.Z) + aim - y, b.Z - a.Z, Range);
        }

        [Test]
        public void Shot_StopsAtThicket_UntilItIsGone()
        {
            var pt = Point("p3_thicket");
            var end = Shoot(pt, 0.8);
            Assert.That(end.Prop?.Kind, Is.EqualTo("thicket"));
            var sword = _kit.Arm("SWORD");
            var dir = new Vec2(pt.Pos.X - end.X, pt.Pos.Z - end.Z);
            for (int i = 1; i <= 30 && _ground.SolidNear(pt.Pos.X, pt.Pos.Z, 0) != null; i++)
            {
                _ground.Strike(new Vec2(end.X, end.Z), dir, sword.Weapon.Reach, sword.Weapon.Arc, tags => sword.Hit(tags), i);
            }
            Assert.That(Shoot(pt, 0.8).Prop?.Kind, Is.Not.EqualTo("thicket"), "срубленные заросли снаряд не держат");
        }

        [Test]
        public void Shot_FliesOverLowProp()
        {
            var pt = Point("p3_thicket");
            Prop pr = _props.Find(q => q.Kind == "thicket" && q.Point == pt.Id);
            double top = pr.Y + _ground.KindOf(pr, null).Height * pr.Scale;
            Assert.That(_shots.Blocker(pr.X, top - 0.1, pr.Z), Is.SameAs(pr));
            Assert.That(_shots.Blocker(pr.X, top + 0.1, pr.Z), Is.Null);
        }

        [Test]
        public void Shot_LandsOnWater_NotOnBottom()
        {
            // Середина реки у сгоревшего моста, отвесно вниз.
            double x = 918.5, z = 495;
            double water = _t.WaterAt(x, z).Value;
            Assert.That(water - _t.HeightAt(x, z), Is.GreaterThan(1), "здесь глубоко");
            var end = _shots.Trace(x, water + 5, z, 0, -1, 0, Range);
            Assert.That(end.Hit, Is.True);
            Assert.That(end.Y, Is.EqualTo(water).Within(1e-6));
        }

        [Test]
        public void Shot_IntoSky_FliesWholeRange()
        {
            var a = Point("start").Pos;
            var end = _shots.Trace(a.X, _shots.Top(a.X, a.Z) + Hand, a.Z, 0, 1, 0, Range);
            Assert.That(end.Hit, Is.False);
            Assert.That(end.Y, Is.EqualTo(_shots.Top(a.X, a.Z) + Hand + Range).Within(1e-6));
        }

        [Test]
        public void Shot_NeverSkipsTrunk()
        {
            // Через каждое из первых двухсот деревьев, с трёх метров: снаряд обязан остановиться, шаг тоньше ствола.
            int tried = 0;
            foreach (var pr in _props.Where(q => q.Kind == "pine" || q.Kind == "birch").Take(200))
            {
                double y = pr.Y + 1.5;
                if (_shots.Blocker(pr.X - 3, y, pr.Z) != null || y <= _shots.Top(pr.X - 3, pr.Z)) continue;
                tried++;
                var end = _shots.Trace(pr.X - 3, y, pr.Z, 1, 0, 0, 6);
                Assert.That(end.Hit && end.X <= pr.X + 1, Is.True, $"{pr.Kind} в {pr.X:0.0}, {pr.Z:0.0}: пролетел до {end.X:0.0}");
            }
            Assert.That(tried, Is.GreaterThan(50));
        }

        [Test]
        public void StandNear_LeavesSolidProp()
        {
            var pt = Point("p3_thicket");
            Assert.That(_walker.CanStand(pt.Pos.X, pt.Pos.Z), Is.False);
            Vec2 p = _walker.StandNear(pt.Pos.X, pt.Pos.Z);
            Assert.That(_walker.CanStand(p.X, p.Z), Is.True);
            Assert.That(Geo.Hypot(p.X - pt.Pos.X, p.Z - pt.Pos.Z), Is.LessThan(5));
        }

        [Test]
        public void Spirit_OfFallenSummon_KeepsBody_LosesHp()
        {
            var golem = new Summon { Name = "Голем", Hp = 40, Damage = 7, Speed = 2, Lasts = 90, Tags = new List<string> { "heavy" } };
            var s = Allies.Spirit(golem, new RaiseEffect { Seconds = 30, HpShare = 0.5 });
            Assert.That((s.Name, s.Hp, s.Damage, s.Lasts), Is.EqualTo(("Дух: Голем", 20.0, 7.0, 30.0)));
            Assert.That(s.Tags, Is.EqualTo(golem.Tags));
        }
    }
}
