// Одно призванное существо на глазах: модель (или простая фигура), клипы, огоньки на костях, частицы, появление и исчезание.
// Что делает существо — решает ядро (Allies), какой клип и когда удар — SummonPose; здесь только показ.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;
using OpenFW.World;

namespace OpenFW.Game
{
    public sealed class SummonFigure
    {
        /// <summary>Сколько ждать после исчезания, пока долетят частицы, с.</summary>
        const float Tail = 2f;
        const float FigureHeight = 2.4f;

        static readonly int State = Shader.PropertyToID("_State"), Origin = Shader.PropertyToID("_Origin");
        static readonly int GhostColor = Shader.PropertyToID("_GhostColor"), EdgeGlow = Shader.PropertyToID("_EdgeGlow");
        static readonly int BodyColor = Shader.PropertyToID("_Color"), Glow = Shader.PropertyToID("_Glow"), Fury = Shader.PropertyToID("_Fury");

        sealed class Spot
        {
            public SummonFxSpot Look;
            public SummonEffect Effect;
            public ParticleSystem System;
            public Transform Bone;
        }

        sealed class Lamp
        {
            public SummonLightLook Look;
            public Light Light;
            public Transform Bone;
        }

        readonly Ally ally;
        readonly SummonLook look;
        readonly SummonModelLook model;
        readonly SummonPose pose;
        readonly GameObject root;
        readonly Transform body;
        readonly Renderer[] renderers;
        /// <summary>Цвета простой фигуры (линейные); у модели — null: цвет в её материалах.</summary>
        readonly Vector4[] colors;
        readonly List<Spot> spots = new List<Spot>();
        readonly float height, seed;
        readonly bool ghost;
        readonly Vector4 ghostColor, edge;

        PlayableGraph graph;
        AnimationMixerPlayable mixer;
        AnimationClipPlayable[] clips;
        readonly List<Lamp> lamps = new List<Lamp>();
        double lastX, lastZ, lastHp;
        float speed, flashUntil, doneAt = -1f;
        bool fxOn = true;

        public Ally Ally => ally;
        /// <summary>Исчезло, и частицы долетели.</summary>
        public bool Finished => doneAt >= 0f && Time.time > doneAt + Tail;
        public Vector3 Position => root.transform.position;

        public SummonFigure(GameWorld game, Ally a, SummonModels models, Transform parent)
        {
            ally = a;
            look = game.Core.SummonLook;
            lastX = a.X;
            lastZ = a.Z;
            lastHp = a.Hp;
            seed = Mathf.Repeat((float)a.Born * 0.37f + (float)a.X * 0.11f, 1f);
            ghost = a.Spec.SpiritOf != null || a.Spec.Illusion;
            ghostColor = Linear(a.Spec.Illusion ? look.GhostIllusion : a.Spec.SpiritOf == "ally" ? look.GhostAlly : look.GhostEnemy, 1f);

            root = new GameObject("Summon " + a.Spec.Name);
            root.transform.SetParent(parent, false);
            root.transform.SetPositionAndRotation(game.OnGround(a.X, a.Z), Facing());

            model = look.ModelOf(a.Spec);
            SummonRig prefab = model != null && models != null ? models.ModelOf(model.Id) : null;
            if (prefab != null)
            {
                SummonRig rig = Object.Instantiate(prefab, root.transform);
                body = rig.transform;
                body.localPosition = Vector3.zero;
                body.localRotation = Quaternion.identity;
                body.localScale = Vector3.one * (float)model.Scale;
                renderers = rig.renderers;
                height = rig.height * (float)model.Scale;
                edge = Linear(model.Edge, 3f);
                pose = new SummonPose(Play(rig), model, look);
                BuildLights();
                BuildFx(models);
            }
            else
            {
                model = null;
                body = new GameObject("Body").transform;
                body.SetParent(root.transform, false);
                height = FigureHeight;
                renderers = Figure(game, models, out colors);
                edge = colors.Length > 0 ? colors[0] * 3f : Vector4.one;
                pose = new SummonPose(look.FallbackLengths, null, look);
            }
            Burst(FxMoment.Spawn);
        }

        // ---------- сборка ----------

        double[] Play(SummonRig rig)
        {
            graph = PlayableGraph.Create("OpenFW Summon");
            graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
            mixer = AnimationMixerPlayable.Create(graph, rig.clips.Length);
            clips = new AnimationClipPlayable[rig.clips.Length];
            var lengths = new double[clips.Length];
            for (int i = 0; i < clips.Length; i++)
            {
                clips[i] = AnimationClipPlayable.Create(graph, rig.clips[i]);
                graph.Connect(clips[i], 0, mixer, i);
                lengths[i] = rig.clips[i].length;
            }
            AnimationPlayableOutput.Create(graph, "Pose", rig.animator).SetSourcePlayable(mixer);
            graph.Play();
            return lengths;
        }

        /// <summary>Простая фигура: дух врага — его же фигура, остальные — из summons.json → fallback.</summary>
        Renderer[] Figure(GameWorld game, SummonModels models, out Vector4[] tint)
        {
            List<PropPart> parts = look.Parts(ally.Spec);
            Enemy fallen = ally.Spec.SpiritOf == null ? null : game.Core.Combat.Enemies.List.Find(e => e.Kind.Id == ally.Spec.SpiritOf);
            if (fallen != null) parts = fallen.Kind.Parts;
            string own;
            if (ally.Spec.Material == null || !game.Core.MaterialColors.TryGetValue(ally.Spec.Material, out own)) own = look.GhostIllusion;
            var list = new Renderer[parts.Count];
            tint = new Vector4[parts.Count];
            for (int i = 0; i < list.Length; i++)
            {
                list[i] = Shapes.Part(parts[i], body);
                if (models != null && models.figure != null) list[i].sharedMaterial = models.figure;
                tint[i] = Linear(parts[i].Color ?? own, 1f);
            }
            return list;
        }

        void BuildLights()
        {
            foreach (SummonLightLook l in model.Lights)
            {
                var go = new GameObject("Light " + l.Bone);
                go.transform.SetParent(root.transform, false);
                Light light = go.AddComponent<Light>();
                light.type = LightType.Point;
                light.color = Shapes.Parse(l.Color);
                light.range = (float)l.Range;
                light.shadows = LightShadows.None;
                light.intensity = 0f;
                lamps.Add(new Lamp { Look = l, Light = light, Bone = Bone(l.Bone) });
            }
        }

        void BuildFx(SummonModels models)
        {
            foreach (SummonFxSpot f in model.Fx)
            {
                SummonEffect e;
                if (!look.Effects.TryGetValue(f.Effect, out e)) continue;
                ParticleSystem ps = SummonFx.Create(e, models.EffectOf(f.Effect), root.transform);
                if (ps == null) continue;
                var s = new Spot { Look = f, Effect = e, System = ps, Bone = Bone(f.Bone) };
                Place(s);
                spots.Add(s);
            }
        }

        Transform Bone(string name)
        {
            foreach (Transform t in body.GetComponentsInChildren<Transform>()) if (t.name == name) return t;
            return body;
        }

        // ---------- кадр ----------

        public void Update(GameWorld game, MaterialPropertyBlock block, Vector3 eye)
        {
            float dt = Time.deltaTime;
            if (doneAt >= 0f || dt <= 0f) return;
            float now = (float)Geo.Hypot(ally.X - lastX, ally.Z - lastZ) / dt;
            speed = Mathf.Lerp(speed, now, 1f - Mathf.Exp(-dt * 12f));
            lastX = ally.X;
            lastZ = ally.Z;
            if (ally.Hp < lastHp) flashUntil = Time.time + (float)look.Flash;
            lastHp = ally.Hp;

            pose.Step(ally, game.Now, dt, speed);
            Transform t = root.transform;
            t.SetPositionAndRotation(game.OnGround(ally.X, ally.Z), Quaternion.RotateTowards(t.rotation, Facing(), (float)look.Turn * dt));
            Animate();

            bool near = (t.position - eye).sqrMagnitude < look.FxDistance * look.FxDistance;
            Effects(near && ally.Mode != AllyMode.Gone);
            for (int i = 0; i < lamps.Count; i++) Shine(lamps[i], i, near);
            Paint(block, t.position);

            if (!pose.Done) return;
            doneAt = Time.time;
            body.gameObject.SetActive(false);
            foreach (Lamp l in lamps) l.Light.enabled = false;
        }

        void Animate()
        {
            if (clips == null)
            {
                // Простая фигура: замах — приседает, как враги.
                body.localScale = pose.Clip == SummonPose.Windup ? new Vector3(1.08f, 0.88f, 1.08f) : Vector3.one;
                return;
            }
            for (int i = 0; i < clips.Length; i++)
            {
                mixer.SetInputWeight(i, (float)pose.Weight[i]);
                clips[i].SetTime(pose.Time[i]);
            }
            graph.Evaluate(0f);
        }

        void Effects(bool on)
        {
            foreach (Spot s in spots)
            {
                Place(s);
                if (on == fxOn || s.Look.On != FxMoment.Always) continue;
                ParticleSystem.EmissionModule e = s.System.emission;
                e.enabled = on;
            }
            if (fxOn && !on && ally.Mode == AllyMode.Gone) Burst(FxMoment.Vanish);
            fxOn = on;
            if (!on) return;
            if (pose.Stepped) Burst(FxMoment.Step);
            if (pose.Struck) Burst(FxMoment.Strike);
        }

        void Place(Spot s) => s.System.transform.position = At(s.Bone, s.Look.At);

        /// <summary>Место у кости: сдвиг — в осях существа, а не кости (её оси у каждой модели свои).</summary>
        Vector3 At(Transform bone, double[] at) =>
            bone.position + root.transform.rotation * (new Vector3((float)at[0], (float)at[1], (float)at[2]) * (float)model.Scale);

        void Burst(FxMoment moment)
        {
            foreach (Spot s in spots) if (s.Look.On == moment) s.System.Emit(s.Effect.Burst);
        }

        void Shine(Lamp lamp, int index, bool near)
        {
            Light light = lamp.Light;
            if (light.enabled != near) light.enabled = near;
            if (!near) return;
            SummonLightLook l = lamp.Look;
            double t = Time.timeAsDouble, own = seed + index * 0.31; // огоньки одного существа не мигают в такт
            Vector3 at = At(lamp.Bone, l.At) + new Vector3((float)l.Sway(t, own, 0), (float)l.Sway(t, own, 1), (float)l.Sway(t, own, 2));
            light.transform.position = at;
            // Волна рун — по часам шейдера (_Time.y), иначе свет разошёлся бы с корой.
            light.intensity = (float)(l.Intensity * l.Power(t, own) * l.Beat(at.y, Time.timeSinceLevelLoad, pose.Fury) * pose.Appear);
        }

        void Paint(MaterialPropertyBlock block, Vector3 at)
        {
            block.Clear();
            block.SetVector(State, new Vector4((float)pose.Appear, Time.time < flashUntil ? 1f : 0f, seed, ghost ? 1f : 0f));
            block.SetVector(Origin, new Vector4(at.x, at.y, at.z, height));
            block.SetVector(GhostColor, ghostColor);
            block.SetVector(EdgeGlow, edge);
            block.SetFloat(Fury, (float)pose.Fury);
            for (int i = 0; i < renderers.Length; i++)
            {
                if (colors != null)
                {
                    block.SetVector(BodyColor, colors[i]);
                    block.SetVector(Glow, colors[i] * (float)look.FallbackGlow);
                }
                renderers[i].SetPropertyBlock(block);
            }
        }

        // Yaw ядра — в схеме области (z на юг), как у врагов (EnemyViews).
        Quaternion Facing() => Quaternion.Euler(0f, -(float)ally.Yaw * Mathf.Rad2Deg, 0f);

        /// <summary>#rrggbb → линейный цвет × сила: в шейдерах существ цвета лежат векторами, Unity их не переводит.</summary>
        static Vector4 Linear(string hex, float power)
        {
            Color c = Shapes.Parse(hex).linear;
            return new Vector4(c.r * power, c.g * power, c.b * power, 1f);
        }

        public void Destroy()
        {
            if (graph.IsValid()) graph.Destroy();
            if (root != null) Object.Destroy(root);
        }
    }
}
