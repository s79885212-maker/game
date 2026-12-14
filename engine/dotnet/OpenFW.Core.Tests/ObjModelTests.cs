// Чтение OBJ природы (Runtime/Core/World/ObjModel.cs): цвет вершины × Kd, листва отдельно от коры.

using NUnit.Framework;
using OpenFW.World;

namespace OpenFW.Tests
{
    public class ObjModelTests
    {
        const string Mtl = "newmtl bark\nKd 0.5 0.4 0.2\n\nnewmtl leaf\nKd 0.4 0.8 0.2\nmap_Kd textures/foliage.png\nmap_d textures/foliage.png\n";
        const string Obj =
            "mtllib t.mtl\no t\n" +
            "v 0 0 0 1 1 1\nv 1 0 0 0.5 0.5 0.5\nv 0 1 0\nvn 0 1 0\nvn 0 1 0\nvn 0 1 0\nusemtl bark\nf 1//1 2//2 3//3\n" +
            "v 0 2 0 0.8 0.8 0.8\nv 1 2 0 1 1 1\nv 0 3 0 1 1 1\nvn 0 0 1\nvn 0 0 1\nvn 0 0 1\nvt 0 0\nvt 1 0\nvt 0 1\nvt 0 0\nvt 0 0\nvt 0 0\n" +
            "usemtl leaf\nf 4/1/4 5/2/5 6/3/6\n";

        [Test]
        public void SplitsSolidAndFoliage()
        {
            ObjModel m = ObjModel.Parse(Obj, Mtl);
            Assert.That(m.VertexCount, Is.EqualTo(6));
            Assert.That(m.Solid, Is.EqualTo(new[] { 0, 1, 2 }));
            Assert.That(m.Foliage, Is.EqualTo(new[] { 3, 4, 5 }));
            Assert.That(m.Texture, Is.EqualTo("textures/foliage.png"));
        }

        [Test]
        public void ColorIsKdTimesVertexTint()
        {
            ObjModel m = ObjModel.Parse(Obj, Mtl);
            Assert.That(m.Color[3], Is.EqualTo(0.25f).Within(1e-6)); // 0.5 × 0.5
            Assert.That(m.Color[6], Is.EqualTo(0.5f).Within(1e-6)); // без цвета вершины — Kd
            Assert.That(m.Color[9], Is.EqualTo(0.32f).Within(1e-6)); // лист 0.4 × 0.8
            Assert.That(m.Uv[8], Is.EqualTo(1f)); Assert.That(m.Uv[11], Is.EqualTo(1f)); // uv вершин листа: (1, 0) и (0, 1)
        }
    }
}
