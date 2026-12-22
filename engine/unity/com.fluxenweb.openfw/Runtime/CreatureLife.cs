// Жизнь мирных существ в сцене Unity: то же ядро, что в песочнице (src/world/fauna.ts → Runtime/Core/World/Fauna.cs).
// Росолени пасутся стадом, замечают героя, убегают от него и от волков, ночью ложатся; мохоспин прячется в панцирь;
// рои мотыльков разлетаются от героя и ночью светятся ярче; павшие роняют добычу, герой подбирает её, проходя рядом.
// Числа — data/creatures.json → behavior, data/combat.json → states, data/loot.json. Замысел — docs/world/creature-behavior.md.
//
// Как поставить: пустой объект → CreatureLife; в «Существа» — модели (их Transform), вид и номер стада;
// в поля файлов — creatures.json, combat.json, loot.json как TextAsset (или пусто — тогда данные не грузятся).
// Клипы: Animation (legacy, клипы glTF) или Animator с состояниями тех же имён (idle, graze, walk, run, alert,
// hurt, death, rest, hide). Нет клипа — играется похожий (как в песочнице).
//
// Координаты: ядро считает в плоскости XZ Unity, yaw = atan2(dx, dz) — это поворот Y Unity в радианах.
// Охоты волков здесь нет: в C# (Enemies.cs) её ещё не дописали. Волки из «Хищников» только пугают оленей.
using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.World;
using UnityEngine;
using Terrain = UnityEngine.Terrain;

namespace OpenFW
{
    [Serializable]
    public class CreatureBody
    {
        [Tooltip("Модель существа в сцене")] public Transform body;
        [Tooltip("Вид из creatures.json → behavior.species: deer, mossback")] public string species = "deer";
        [Tooltip("Номер стада: первый в стаде — вожак, остальные держатся рядом")] public int herd;
    }

    [Serializable]
    public class MothSwarmBody
    {
        [Tooltip("Центр роя (обычно камень руны)")] public Transform centre;
        [Tooltip("Модель мотылька: будет создано count копий")] public GameObject moth;
        public int count = 6;
        [Tooltip("Радиус кружения, м")] public float radius = 3f;
        [Tooltip("Высота над центром: от и до, м")] public Vector2 height = new Vector2(1f, 3f);
    }

    public class CreatureLife : MonoBehaviour
    {
        [Header("Данные (data/*.json как TextAsset)")]
        public TextAsset creaturesJson;
        public TextAsset combatJson;
        public TextAsset lootJson;
        [Tooltip("Зерно случайности (как seed песочницы)")] public int seed = 77;

        [Header("Сцена")]
        [Tooltip("Герой; пусто — HeroController в сцене")] public Transform hero;
        [Tooltip("Долина; пусто — найдётся в сцене")] public ValleyRoot valley;
        [Tooltip("Что мешает идти (стволы, стены): луч на высоте груди")] public LayerMask obstacles = 1;
        [Tooltip("Глубже этого в воду существа не заходят, м")] public float maxWater = 0.3f;
        [Tooltip("Хищники рядом: от них олени бегут")] public Transform[] predators = new Transform[0];

        [Header("Время суток")]
        [Range(0, 24)] public float hour = 12f;
        [Tooltip("Минут на сутки; 0 — час не идёт")] public float dayMinutes = 0f;

        [Header("Существа и рои")]
        public List<CreatureBody> creatures = new List<CreatureBody>();
        public List<MothSwarmBody> swarms = new List<MothSwarmBody>();
        [Tooltip("Модель предмета добычи на земле (пусто — добыча без вида, только в сумку)")] public GameObject dropModel;
        [Tooltip("Как быстро существо поворачивается к новому направлению")] public float turnSmooth = 8f;

        /// <summary>События существ (испуг, удар, смерть, оживление) — для журнала и звука.</summary>
        public event Action<FaunaEvent> OnFauna;
        /// <summary>События добычи (выпала, подобрана, сумка полна, исчезла).</summary>
        public event Action<LootEvent> OnLoot;

        public Fauna Core { get; private set; }
        public Loot Loot { get; private set; }

        readonly Dictionary<Animal, CreatureBody> bodies = new Dictionary<Animal, CreatureBody>();
        readonly Dictionary<Transform, Animal> byBody = new Dictionary<Transform, Animal>();
        readonly Dictionary<Animal, string> playing = new Dictionary<Animal, string>();
        readonly Dictionary<int, GameObject> dropViews = new Dictionary<int, GameObject>();
        readonly List<Transform[]> mothViews = new List<Transform[]>();
        MaterialPropertyBlock glowBlock;
        ValleyData data;
        Terrain ground;
        float now;

        static readonly Dictionary<string, string> Fallback = new Dictionary<string, string>
        {
            { "run", "walk" }, { "alert", "idle" }, { "graze", "idle" }, { "hide", "idle" },
            { "hurt", "idle" }, { "rest", "idle" }, { "eat", "graze" }, { "death", "idle" },
        };

        sealed class Ground : IFaunaGround
        {
            public CreatureLife life;
            public bool CanStep(double fx, double fz, double tx, double tz) => life.CanStep((float)fx, (float)fz, (float)tx, (float)tz);
        }

        void Start()
        {
            if (creaturesJson == null || combatJson == null || lootJson == null)
            {
                Debug.LogWarning("CreatureLife: нужны creatures.json, combat.json и loot.json — существа стоят.");
                enabled = false;
                return;
            }
            if (valley == null) valley = FindAnyObjectByType<ValleyRoot>();
            data = valley != null ? valley.data : null;
            ground = valley != null ? valley.GetComponentInChildren<Terrain>() : Terrain.activeTerrain;
            if (hero == null)
            {
                var h = FindAnyObjectByType<HeroController>();
                if (h != null) hero = h.transform;
            }

            var behavior = FaunaParams.FromJson(JsonReader.Parse(creaturesJson.text)["behavior"]);
            var defs = StateDef.AllFromJson(JsonReader.Parse(combatJson.text)["states"]);
            Loot = new Loot(LootData.FromJson(JsonReader.Parse(lootJson.text)));

            var spawns = new List<AnimalSpawn>();
            var used = new List<CreatureBody>();
            foreach (var c in creatures)
            {
                if (c.body == null) continue;
                var p = c.body.position;
                spawns.Add(new AnimalSpawn { Species = c.species, X = p.x, Z = p.z, Rot = c.body.eulerAngles.y * Mathf.Deg2Rad, Scale = c.body.lossyScale.x, Herd = c.herd });
                used.Add(c);
            }
            var swarmSpawns = new List<SwarmSpawn>();
            foreach (var s in swarms)
            {
                if (s.centre == null) continue;
                var p = s.centre.position;
                swarmSpawns.Add(new SwarmSpawn { X = p.x, Z = p.z, Y = p.y, Count = s.count, Radius = s.radius, HeightMin = s.height.x, HeightMax = s.height.y });
            }
            Core = new Fauna(spawns, swarmSpawns, behavior, defs, new Ground { life = this }, seed);
            // Вид без поведения ядро пропускает — сопоставляем по индексу в списке (Animal.Index).
            foreach (var a in Core.List)
            {
                bodies[a] = used[a.Index];
                byBody[used[a.Index].body] = a;
            }
            foreach (var s in swarms)
            {
                if (s.centre == null) continue;
                var views = new Transform[s.count];
                for (int k = 0; k < s.count; k++)
                {
                    views[k] = s.moth != null ? Instantiate(s.moth, s.centre).transform : null;
                }
                mothViews.Add(views);
            }
            glowBlock = new MaterialPropertyBlock();
        }

        /// <summary>Можно ли существу шагнуть: в пределах земли, не круче walkSlope, не в глубокую воду, не сквозь стволы.</summary>
        bool CanStep(float fx, float fz, float tx, float tz)
        {
            if (ground == null) return true;
            var td = ground.terrainData;
            Vector3 origin = ground.transform.position;
            float u = (tx - origin.x) / td.size.x, v = (tz - origin.z) / td.size.z;
            if (u < 0f || u > 1f || v < 0f || v > 1f) return false;
            if (data != null && td.GetSteepness(u, v) > data.walkSlope) return false;
            float y = ground.SampleHeight(new Vector3(tx, 0f, tz)) + origin.y;
            if (data != null && data.DepthAt(new Vector3(tx, y, tz)) > maxWater) return false;
            float fy = ground.SampleHeight(new Vector3(fx, 0f, fz)) + origin.y;
            Vector3 from = new Vector3(fx, fy + 0.6f, fz), to = new Vector3(tx, y + 0.6f, tz);
            Vector3 d = to - from;
            return !Physics.Raycast(from, d.normalized, d.magnitude + 0.3f, obstacles, QueryTriggerInteraction.Ignore);
        }

        float GroundY(float x, float z) => ground != null ? ground.SampleHeight(new Vector3(x, 0f, z)) + ground.transform.position.y : 0f;

        void Update()
        {
            if (Core == null) return;
            float dt = Mathf.Min(Time.deltaTime, 0.25f);
            now += dt;
            if (dayMinutes > 0f) hour = Mathf.Repeat(hour + dt * 24f / (dayMinutes * 60f), 24f);

            var view = new FaunaView { Hour = hour, HeroAlive = hero != null };
            if (hero != null)
            {
                view.HeroX = hero.position.x;
                view.HeroZ = hero.position.z;
            }
            foreach (var w in predators)
                if (w != null && w.gameObject.activeInHierarchy) view.Predators.Add((w.position.x, w.position.z));

            foreach (var e in Core.Update(now, dt, view)) Handle(e);
            if (hero != null)
                foreach (var le in Loot.Update(now, hero.position.x, hero.position.z, true)) HandleLoot(le);

            foreach (var kv in bodies) Steer(kv.Key, kv.Value.body, dt);
            MoveMoths();
        }

        void Steer(Animal a, Transform body, float dt)
        {
            bool shown = Core.CorpseShown(a, now);
            if (body.gameObject.activeSelf != shown) body.gameObject.SetActive(shown);
            if (!shown) return;
            body.position = new Vector3((float)a.X, GroundY((float)a.X, (float)a.Z), (float)a.Z);
            var want = Quaternion.Euler(0f, (float)a.Yaw * Mathf.Rad2Deg, 0f);
            body.rotation = Quaternion.Slerp(body.rotation, want, 1f - Mathf.Exp(-turnSmooth * dt));
            string clip = Fauna.ClipOf(a, now);
            playing.TryGetValue(a, out var was);
            if (was != clip)
            {
                playing[a] = clip;
                Play(body, clip, clip == "hurt" || clip == "death");
            }
        }

        static void Play(Transform body, string clip, bool once)
        {
            var anim = body.GetComponentInChildren<Animation>();
            if (anim != null)
            {
                string name = anim[clip] != null ? clip : Fallback.TryGetValue(clip, out var f) && anim[f] != null ? f : "idle";
                if (anim[name] == null) return;
                anim[name].wrapMode = once || name == "rest" ? WrapMode.ClampForever : WrapMode.Loop;
                anim.CrossFade(name, 0.25f);
                return;
            }
            var animator = body.GetComponentInChildren<Animator>();
            if (animator == null) return;
            int hash = Animator.StringToHash(clip);
            if (!animator.HasState(0, hash) && Fallback.TryGetValue(clip, out var fb)) hash = Animator.StringToHash(fb);
            if (animator.HasState(0, hash)) animator.CrossFadeInFixedTime(hash, 0.25f);
        }

        void Handle(FaunaEvent e)
        {
            if (e.Type == "die")
            {
                foreach (var le in Loot.DropFrom(e.Loot, e.Animal.Id, e.Animal.Deaths, e.Animal.X, e.Animal.Z, now)) HandleLoot(le);
            }
            OnFauna?.Invoke(e);
        }

        void HandleLoot(LootEvent e)
        {
            var d = e.Drop;
            if (e.Type == "drop" && dropModel != null)
            {
                var go = Instantiate(dropModel, new Vector3((float)d.X, GroundY((float)d.X, (float)d.Z) + 0.25f, (float)d.Z), Quaternion.identity, transform);
                go.name = $"Добыча: {Loot.NameOf(d.Item)} ×{d.Count}";
                dropViews[d.Id] = go;
            }
            else if ((e.Type == "expire" || (e.Type == "pickup" && d.Count <= 0)) && dropViews.TryGetValue(d.Id, out var go))
            {
                Destroy(go);
                dropViews.Remove(d.Id);
            }
            OnLoot?.Invoke(e);
        }

        void MoveMoths()
        {
            var m = Core.Moths;
            for (int i = 0; i < mothViews.Count; i++)
            {
                var views = mothViews[i];
                var w = Core.Swarms[i];
                for (int k = 0; k < views.Length; k++)
                {
                    if (views[k] == null) continue;
                    var pose = Fauna.MothAt(w, Core.Orbits[i][k], now, Core.Scatter[i], Core.Wide, m);
                    views[k].position = new Vector3((float)pose.X, (float)pose.Y, (float)pose.Z);
                    // Мотылёк летит по касательной к орбите (−sin a, cos a); у Unity это поворот Y = −a — его и даёт ядро.
                    views[k].rotation = Quaternion.Euler(0f, (float)pose.Yaw * Mathf.Rad2Deg, 0f);
                    views[k].localScale = new Vector3(0.4f + 0.6f * (float)pose.Flap, 1f, 1f);
                    var r = views[k].GetComponentInChildren<Renderer>();
                    if (r != null)
                    {
                        r.GetPropertyBlock(glowBlock);
                        glowBlock.SetColor("_EmissionColor", Color.white * (float)Core.Glow);
                        r.SetPropertyBlock(glowBlock);
                    }
                }
            }
        }

        // ---------- для боя героя ----------

        /// <summary>Существо по его модели (null — это не существо или у вида нет поведения).</summary>
        public Animal AnimalOf(Transform body)
        {
            for (var t = body; t != null; t = t.parent)
                if (byBody.TryGetValue(t, out var a)) return a;
            return null;
        }

        /// <summary>Удар героя по существу из точки from. Олень бежит, мохоспин прячется; павший роняет добычу.</summary>
        public void Hurt(Transform body, float amount, Vector3 from)
        {
            var a = AnimalOf(body);
            if (a == null) return;
            foreach (var e in Core.Hurt(a, amount, from.x, from.z, now)) Handle(e);
        }

        /// <summary>Состояние на существо (горит, опутан…): из реакции заклинания.</summary>
        public void AddState(Transform body, string tag)
        {
            var a = AnimalOf(body);
            if (a != null) Core.AddState(a, tag, now);
        }
    }
}
