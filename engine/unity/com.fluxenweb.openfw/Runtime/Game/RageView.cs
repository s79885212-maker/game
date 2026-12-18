// Ярость — как выглядит усиление воина (warrior.json → inner.look, как web/rage.js): пока горит, вокруг героя
// пульсирует аура цвета color, от ног поднимаются угли цвета core. Разгорается и гаснет плавно (fade).
// Одна аура и одна система частиц на героя — создаются один раз.
using UnityEngine;
using OpenFW.World;

namespace OpenFW.Game
{
    [RequireComponent(typeof(HeroWarrior))]
    public class RageView : MonoBehaviour
    {
        HeroWarrior warrior;
        HeroMagic magic;
        RageLook look;
        Transform aura;
        Material auraMat;
        ParticleSystem embers;
        Color color;
        float glow;

        void Awake()
        {
            warrior = GetComponent<HeroWarrior>();
            magic = GetComponent<HeroMagic>();
        }

        void Update()
        {
            if (look == null)
            {
                if (magic.game == null || magic.game.Core == null) return;
                Build(magic.game.Core.Warrior.Inner.Look);
            }
            // Яркость тянется к цели со скоростью fade; цель растёт с силой усиления, не выше maxGlow.
            float target = warrior.InnerOn ? Mathf.Min((float)look.MaxGlow, (float)warrior.Power) : 0f;
            glow = Mathf.MoveTowards(glow, target, (float)look.Fade * Time.deltaTime);
            bool on = glow > 0.01f;
            if (aura.gameObject.activeSelf != on) aura.gameObject.SetActive(on);
            var emission = embers.emission;
            emission.enabled = warrior.InnerOn;
            if (!on) return;
            float pulse = 0.85f + 0.15f * Mathf.Sin(Time.time * (float)look.Pulse);
            Color c = color;
            c.a = (float)look.Aura * glow / (float)look.MaxGlow * pulse;
            auraMat.color = c;
            float r = (float)look.Radius * 2f * pulse;
            aura.localScale = new Vector3(r, (float)look.Height, r);
        }

        void Build(RageLook l)
        {
            look = l;
            color = Shapes.Parse(l.Color);
            GameObject g = Shapes.Make("sphere", "Rage aura", Shapes.Glow);
            g.transform.SetParent(transform, false);
            g.transform.localPosition = new Vector3(0f, (float)l.Height / 2f, 0f);
            Renderer r = g.GetComponent<Renderer>();
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            auraMat = new Material(Shader.Find("Sprites/Default")) { name = "OpenFW Rage" };
            r.sharedMaterial = auraMat;
            aura = g.transform;
            g.SetActive(false);

            var pg = new GameObject("Rage embers");
            pg.transform.SetParent(transform, false);
            pg.transform.localRotation = Quaternion.Euler(-90f, 0f, 0f); // вверх
            embers = pg.AddComponent<ParticleSystem>();
            embers.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = embers.main;
            main.startColor = Shapes.Parse(l.Core);
            main.startSize = (float)l.EmberSize;
            main.startSpeed = (float)l.Rise;
            main.startLifetime = (float)(l.Height / System.Math.Max(0.1, l.Rise));
            main.maxParticles = Mathf.Max(1, l.Embers);
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            var shape = embers.shape;
            shape.shapeType = ParticleSystemShapeType.Circle;
            shape.radius = (float)l.Radius;
            var emission = embers.emission;
            emission.rateOverTime = l.Embers / main.startLifetime.constant;
            emission.enabled = false;
            pg.GetComponent<ParticleSystemRenderer>().sharedMaterial = new Material(Shader.Find("Sprites/Default")) { name = "OpenFW Embers" };
            embers.Play();
        }
    }
}
