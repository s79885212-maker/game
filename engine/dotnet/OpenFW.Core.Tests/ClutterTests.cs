// Мелочь под ногами (Runtime/Core/World/Clutter.cs): те же места, что в src/world/clutter.ts, и чтение data/clutter.json.
// Эталон чисел получен запуском clutterAround на плоской земле с теми же правилами.

using System.Collections.Generic;
using NUnit.Framework;
using OpenFW.Core;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class ClutterTests
    {
        private const string Flat = "{\"radius\":6,\"rebuild\":1,\"cell\":1.25,\"kinds\":{\"a\":{\"modelSet\":\"x\",\"variants\":[0,1],\"scale\":[0.5,1.5]},\"b\":{\"modelSet\":\"y\",\"variants\":[2],\"scale\":[1,1]}},\"surfaces\":{\"m\":{\"a\":0.4,\"b\":0.2}},\"clumps\":{\"scale\":9,\"strength\":0.8},\"maxSlope\":90,\"seed\":4242}";

        private static List<ClutterItem> Around(ClutterRules r, System.Func<double, double, bool> free)
        {
            var list = new List<ClutterItem>();
            r.Around(50, 50, 6, 100, (x, z) => "m", free, list);
            return list;
        }

        [Test]
        public void SamePlaces_AsTypeScript()
        {
            List<ClutterItem> items = Around(ClutterRules.Create(JsonReader.Parse(Flat)), (x, z) => true);
            Assert.That(items.Count, Is.EqualTo(30));
            Assert.That(items[0].Kind.Id, Is.EqualTo("a"));
            Assert.That(items[0].X, Is.EqualTo(48.06498511927202).Within(1e-9));
            Assert.That(items[0].Z, Is.EqualTo(44.785587784135714).Within(1e-9));
            Assert.That(items[0].Rot, Is.EqualTo(2.203701091647344).Within(1e-9));
            Assert.That(items[0].Scale, Is.EqualTo(0.8062064531259239).Within(1e-9));
            Assert.That(items[1].Kind.Id, Is.EqualTo("b"));
            Assert.That(items[1].Variant, Is.EqualTo(2));
            Assert.That(items[3].X, Is.EqualTo(45.52688845410012).Within(1e-9));
        }

        [Test]
        public void NoSurfaceOrBusyPlace_GrowsNothing()
        {
            ClutterRules r = ClutterRules.Create(JsonReader.Parse(Flat));
            Assert.That(Around(r, (x, z) => false), Is.Empty);
            var list = new List<ClutterItem>();
            r.Around(50, 50, 6, 100, (x, z) => null, (x, z) => true, list);
            Assert.That(list, Is.Empty);
        }

        [Test]
        public void GameData_IsRead()
        {
            ClutterRules r = ClutterRules.Create(DataFiles.FromFolder(Golden.DataDir).Read("clutter.json"));
            Assert.That(r.UnityEnabled, Is.True);
            Assert.That(r.UnityRadius, Is.GreaterThan(0));
            Assert.That(r.Surfaces["meadow"], Is.Not.Empty);
            Assert.That(r.Kinds.Find(k => k.Id == "grass").Model(1), Is.EqualTo("nature/grass_b_lod0"));
        }
    }
}
