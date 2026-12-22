// Частицы призванных существ из записи data/summons.json → effects: одна сборка на все эффекты, разница — только в числах.
// Система живёт столько же, сколько существо; частицы — в мире, поэтому дым и пыль остаются позади идущего.
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    public static class SummonFx
    {
        static Mesh shard;

        /// <summary>Система частиц под parent; без материала (долина импортирована до появления существ) — null.</summary>
        public static ParticleSystem Create(SummonEffect e, Material material, Transform parent)
        {
            if (material == null) return null;
            var go = new GameObject("Fx " + e.Id);
            go.transform.SetParent(parent, false);
            var ps = go.AddComponent<ParticleSystem>();

            ParticleSystem.MainModule main = ps.main;
            main.loop = true;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.startLifetime = Range(e.Life);
            main.startSpeed = Range(e.Speed);
            main.startSize = Range(e.Size);
            main.gravityModifier = (float)e.Gravity;
            main.maxParticles = e.Max;
            main.startColor = Color.white;
            if (e.Solid)
            {
                main.startRotation3D = true;
                main.startRotationX = main.startRotationY = main.startRotationZ = Turn();
            }
            else main.startRotation = Turn();

            ParticleSystem.EmissionModule emission = ps.emission;
            emission.rateOverTime = (float)e.Rate;
            emission.enabled = e.Rate > 0;

            Shape(ps.shape, e);

            ParticleSystem.ColorOverLifetimeModule color = ps.colorOverLifetime;
            color.enabled = !e.Solid;
            if (!e.Solid) color.color = Fade(e);

            ParticleSystem.SizeOverLifetimeModule size = ps.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, 1f, 1f, (float)e.Grow));

            if (e.Pull > 0)
            {
                ParticleSystem.VelocityOverLifetimeModule v = ps.velocityOverLifetime;
                v.enabled = true;
                v.radial = -(float)e.Pull; // к центру: существо собирается из осколков и брызг
            }
            if (e.Turbulence > 0)
            {
                ParticleSystem.NoiseModule noise = ps.noise;
                noise.enabled = true;
                noise.strength = (float)e.Turbulence;
                noise.frequency = 0.8f;
            }

            var r = go.GetComponent<ParticleSystemRenderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            if (e.Solid)
            {
                r.renderMode = ParticleSystemRenderMode.Mesh;
                r.mesh = Shard;
                r.enableGPUInstancing = false; // шейдер тела не знает про инстансы частиц
            }
            else if (e.Flat) r.renderMode = ParticleSystemRenderMode.HorizontalBillboard;
            else if (e.Stretch > 0)
            {
                r.renderMode = ParticleSystemRenderMode.Stretch;
                r.velocityScale = (float)e.Stretch;
                r.lengthScale = 1f;
            }
            ps.Play();
            return ps;
        }

        static ParticleSystem.MinMaxCurve Range(double[] r) => new ParticleSystem.MinMaxCurve((float)r[0], (float)r[1]);
        static ParticleSystem.MinMaxCurve Turn() => new ParticleSystem.MinMaxCurve(0f, Mathf.PI * 2f);

        static void Shape(ParticleSystem.ShapeModule s, SummonEffect e)
        {
            s.enabled = true;
            s.radius = Mathf.Max(0.01f, (float)e.Radius);
            switch (e.Shape)
            {
                // Конус и полусфера Unity смотрят вдоль z — поворачиваем вверх; круг лежит в плоскости xy — кладём на землю.
                case "cone": s.shapeType = ParticleSystemShapeType.Cone; s.angle = 14f; s.rotation = new Vector3(-90f, 0f, 0f); break;
                case "hemisphere": s.shapeType = ParticleSystemShapeType.Hemisphere; s.rotation = new Vector3(-90f, 0f, 0f); break;
                case "ring": s.shapeType = ParticleSystemShapeType.Circle; s.radiusThickness = 0.5f; s.rotation = new Vector3(-90f, 0f, 0f); break;
                default: s.shapeType = ParticleSystemShapeType.Sphere; break;
            }
            // Собирающиеся осколки слетаются издалека, а не из середины.
            if (e.Pull > 0) s.radiusThickness = 0.35f;
        }

        /// <summary>Цвет и прозрачность по жизни частицы; первые 8% — плавное появление, чтобы дым не «выскакивал».</summary>
        static ParticleSystem.MinMaxGradient Fade(SummonEffect e)
        {
            var g = new Gradient();
            g.SetKeys(
                new[] { new GradientColorKey(Shapes.Parse(e.ColorFrom), 0f), new GradientColorKey(Shapes.Parse(e.ColorTo), 1f) },
                new[] { new GradientAlphaKey(0f, 0f), new GradientAlphaKey((float)e.OpacityFrom, 0.08f), new GradientAlphaKey((float)e.OpacityTo, 1f) });
            return new ParticleSystem.MinMaxGradient(g);
        }

        /// <summary>Осколок — неровный восьмигранник размером около 1 м с плоскими гранями.</summary>
        static Mesh Shard
        {
            get
            {
                if (shard != null) return shard;
                Vector3[] p =
                {
                    new Vector3(0.05f, 0.62f, -0.04f), new Vector3(-0.06f, -0.48f, 0.05f),
                    new Vector3(0.42f, 0.04f, 0.1f), new Vector3(-0.05f, -0.08f, 0.4f), new Vector3(-0.38f, 0.1f, -0.06f), new Vector3(0.08f, 0.02f, -0.36f),
                };
                var v = new System.Collections.Generic.List<Vector3>();
                var t = new System.Collections.Generic.List<int>();
                for (int i = 0; i < 4; i++)
                {
                    int a = 2 + i, b = 2 + (i + 1) % 4;
                    Face(v, t, p[0], p[b], p[a]);
                    Face(v, t, p[1], p[a], p[b]);
                }
                shard = new Mesh { name = "OpenFW Shard" };
                shard.SetVertices(v);
                shard.SetTriangles(t, 0);
                shard.RecalculateNormals();
                shard.RecalculateBounds();
                return shard;
            }
        }

        static void Face(System.Collections.Generic.List<Vector3> v, System.Collections.Generic.List<int> t, Vector3 a, Vector3 b, Vector3 c)
        {
            for (int i = 0; i < 3; i++) t.Add(v.Count + i);
            v.Add(a);
            v.Add(b);
            v.Add(c);
        }
    }
}
