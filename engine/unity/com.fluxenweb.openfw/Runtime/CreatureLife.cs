// Жизнь мирных существ в сцене Unity: то же ядро, что в песочнице (src/world/fauna.ts → Runtime/Core/World/Fauna.cs).
// Росолени пасутся стадом, замечают героя, убегают от него и от волков, ночью ложатся; мохоспин прячется в панцирь;
// рои мотыльков разлетаются от героя и ночью светятся ярче; павшие роняют добычу, герой подбирает её, проходя рядом.
// Числа — data/creatures.json → behavior, data/combat.json → states, data/loot.json. Замысел — docs/world/creature-behavior.md.
//
// Ставит и заполняет импорт долины (Editor/CreatureBuilder.cs). Можно и руками: пустой объект → CreatureLife; в «Существа» —
// модели (их Transform), вид и номер стада. Поля файлов пусты — таблицы берутся там же, где у игры (GameWorld.DataDir).
// Клипы — CreatureClips. Когда ядро игры готово, шаг зверей считает общий Walker, как в песочнице; до этого — Terrain и луч.
//
// Координаты: ядро считает в плоскости XZ Unity, yaw = atan2(dx, dz) — это поворот Y Unity в радианах.
// Охота волков — в бою (Core/World/Enemies.Hunt.cs): добычу он видит через IWild, укус возвращается сюда же (Prey, Bite ниже).
// Бой считает в координатах области, поэтому добыча и место укуса переводятся.
using System;
using System.Collections.Generic;
using System.IO;
using OpenFW.Core;
using OpenFW.Game;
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

    public class CreatureLife : MonoBehaviour, IWild
    {
        [Header("Данные (data/*.json как TextAsset)")]
        public TextAsset creaturesJson;
        public TextAsset combatJson;
        public TextAsset lootJson;
        [Tooltip("Зерно случайности; 0 — из creatures.json, как в песочнице")] public int seed = 0;

        [Header("Сцена")]
        [Tooltip("Герой; пусто — HeroController в сцене")] public Transform hero;
        [Tooltip("Долина; пусто — найдётся в сцене")] public ValleyRoot valley;
        [Tooltip("Что мешает идти (стволы, стены): луч на высоте груди")] public LayerMask obstacles = 1;
        [Tooltip("Глубже этого в воду существа не заходят, м")] public float maxWater = 0.3f;
        [Tooltip("Игра; пусто — найдётся в сцене (нет её — звери живут сами по себе)")] public GameWorld game;
        [Tooltip("Дальше этого от камеры рои мотыльков не рисуются, м")] public float viewDistance = 340f;
        [Tooltip("Ещё хищники, кроме волков игры: от них олени бегут")] public Transform[] predators = new Transform[0];

        [Header("Время суток")]
        [Tooltip("Который час. Есть DayNight — час ставит он")] [Range(0, 24)] public float hour = 12f;
        [Tooltip("Минут на сутки; 0 — час не идёт")] public float dayMinutes = 0f;

        [Header("Существа и рои")]
        public List<CreatureBody> creatures = new List<CreatureBody>();
        public List<MothSwarmBody> swarms = new List<MothSwarmBody>();
        [Tooltip("Модель предмета добычи на земле (пусто — светящийся ромб цвета предмета)")] public GameObject dropModel;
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
        /// <summary>Виды врагов, которые охотятся (combat.json → enemies → hunt): их боятся олени.</summary>
        readonly HashSet<string> hunters = new HashSet<string>();
        readonly List<PreyView> prey = new List<PreyView>();
        readonly Dictionary<string, string> names = new Dictionary<string, string>();
        readonly List<Transform[]> mothViews = new List<Transform[]>();
        readonly List<Transform> swarmCentres = new List<Transform>();
        LootViews drops;
        // Одна краска на всех мотыльков — копия на время игры: ночью она ярче.
        Material mothGlow;
        ValleyData data;
        Terrain ground;
        float now;

        sealed class Ground : IFaunaGround
        {
            public CreatureLife life;
            public bool CanStep(double fx, double fz, double tx, double tz) => life.CanStep((float)fx, (float)fz, (float)tx, (float)tz);
        }

        void Start()
        {
            Json world, fight, loot;
            try
            {
                world = Table(creaturesJson, "creatures.json");
                fight = Table(combatJson, "combat.json");
                loot = Table(lootJson, "loot.json");
            }
            catch (Exception e)
            {
                Debug.LogWarning("CreatureLife: звери стоят — таблицы не читаются (" + e.Message + "). Переимпортируйте долину.");
                enabled = false;
                return;
            }
            if (game == null) game = FindAnyObjectByType<GameWorld>();
            if (valley == null) valley = FindAnyObjectByType<ValleyRoot>();
            data = valley != null ? valley.data : null;
            ground = valley != null ? valley.GetComponentInChildren<Terrain>() : Terrain.activeTerrain;
            if (hero == null)
            {
                var h = FindAnyObjectByType<HeroController>();
                if (h != null) hero = h.transform;
            }

            var behavior = FaunaParams.FromJson(world["behavior"]);
            var defs = StateDef.AllFromJson(fight["states"]);
            foreach (var kind in fight["enemies"].Items) if (kind["hunt"].IsObject) hunters.Add(kind["id"].AsString);
            foreach (var kv in world["species"].Entries) names[kv.Key] = kv.Value["name"].AsString;
            if (seed == 0) seed = (int)world["seed"].AsNumber;
            Loot = new Loot(LootData.FromJson(loot));
            drops = new LootViews(transform, dropModel);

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
                    if (s.moth == null) continue;
                    views[k] = Instantiate(s.moth, s.centre).transform;
                    var r = views[k].GetComponentInChildren<Renderer>();
                    if (r == null) continue;
                    if (mothGlow == null) mothGlow = new Material(r.sharedMaterial);
                    r.sharedMaterial = mothGlow;
                }
                mothViews.Add(views);
                swarmCentres.Add(s.centre);
            }
        }

        void OnDisable()
        {
            // Звери выключены — волкам некого ловить.
            if (game != null && game.Core != null && ReferenceEquals(game.Core.Combat.Wild, this)) game.Core.Combat.Wild = null;
        }

        void OnDestroy()
        {
            if (mothGlow != null) Destroy(mothGlow);
        }

        /// <summary>Таблица: из поля или из копии data/, которую кладёт импорт.</summary>
        static Json Table(TextAsset asset, string file)
        {
            return JsonReader.Parse(asset != null ? asset.text : File.ReadAllText(Path.Combine(GameWorld.DataDir, file)));
        }

        /// <summary>Можно ли существу шагнуть: в пределах земли, не круче walkSlope, не в глубокую воду, не сквозь стволы.</summary>
        bool CanStep(float fx, float fz, float tx, float tz)
        {
            if (game != null && game.Core != null && data != null)
            {
                Vector2 a = data.ToArea(new Vector3(fx, 0f, fz)), b = data.ToArea(new Vector3(tx, 0f, tz));
                return game.Core.Walker.CanStep(a.x, a.y, b.x, b.y);
            }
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
            bool heroAlive = view.HeroAlive;
            if (game != null && game.Core != null && data != null)
            {
                game.Core.Combat.Wild = this; // ядро собирается в фоне: готово — волки видят добычу
                var h = game.Core.Combat.Hero;
                heroAlive = view.HeroAlive = hero != null && h.Alive;
                view.HeroHidden = h.Status.Hidden;
                foreach (Enemy e in game.Core.Combat.Enemies.List)
                {
                    if (e.Mode == EnemyMode.Dead || !hunters.Contains(e.Kind.Id)) continue;
                    Vector3 p = data.ToWorld((float)e.X, (float)e.Z, 0f);
                    view.Predators.Add((p.x, p.z));
                }
            }
            foreach (var w in predators)
                if (w != null && w.gameObject.activeInHierarchy) view.Predators.Add((w.position.x, w.position.z));

            foreach (var e in Core.Update(now, dt, view)) Handle(e);
            if (hero != null)
                foreach (var le in Loot.Update(now, hero.position.x, hero.position.z, heroAlive)) HandleLoot(le);

            foreach (var kv in bodies) Steer(kv.Key, kv.Value.body, dt);
            MoveMoths();
            drops.Update((float)now);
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
                CreatureClips.Play(body, clip, clip == "hurt" ? 0.08f : clip == "run" || clip == "death" ? 0.15f : 0.3f);
            }
        }

        void Handle(FaunaEvent e)
        {
            if (e.Type == "die")
            {
                // Номер смерти — с нуля, как в песочнице: та же добыча при том же seed.
                foreach (var le in Loot.DropFrom(e.Loot, e.Animal.Id, e.Animal.Deaths - 1, e.Animal.X, e.Animal.Z, now)) HandleLoot(le);
            }
            OnFauna?.Invoke(e);
        }

        void HandleLoot(LootEvent e)
        {
            var d = e.Drop;
            if (e.Type == "drop")
            {
                var at = new Vector3((float)d.X, GroundY((float)d.X, (float)d.Z), (float)d.Z);
                drops.Show(d.Id, $"Добыча: {Loot.NameOf(d.Item)} ×{d.Count}", Loot.Data.Items.TryGetValue(d.Item, out var item) ? item.Color : null, at);
            }
            else if (e.Type == "expire" || (e.Type == "pickup" && d.Count <= 0)) drops.Hide(d.Id);
            OnLoot?.Invoke(e);
        }

        void MoveMoths()
        {
            var m = Core.Moths;
            // Ночью ярче: краска нарисована для дня.
            if (mothGlow != null) mothGlow.SetFloat("_GlowPower", (float)(Core.Glow / m.GlowDay));
            Camera cam = Camera.main;
            for (int i = 0; i < mothViews.Count; i++)
            {
                Transform centre = swarmCentres[i];
                bool shown = cam == null || (centre.position - cam.transform.position).sqrMagnitude < viewDistance * viewDistance;
                if (centre.gameObject.activeSelf != shown) centre.gameObject.SetActive(shown);
                if (!shown) continue;
                var views = mothViews[i];
                var w = Core.Swarms[i];
                for (int k = 0; k < views.Length; k++)
                {
                    if (views[k] == null) continue;
                    var pose = Fauna.MothAt(w, Core.Orbits[i][k], now, Core.Scatter[i], Core.Wide, m);
                    views[k].position = new Vector3((float)pose.X, (float)pose.Y, (float)pose.Z);
                    // Мотылёк летит по касательной к орбите (−sin a, cos a); у Unity это поворот Y = −a — его и даёт ядро.
                    views[k].rotation = Quaternion.Euler(0f, (float)pose.Yaw * Mathf.Rad2Deg, 0f);
                    float pulse = 1.4f + 0.25f * Mathf.Sin((float)(now * 2 + Core.Orbits[i][k].Ph));
                    views[k].localScale = new Vector3((float)pose.Flap * pulse, pulse, pulse);
                }
            }
        }

        // ---------- охота волков (IWild) ----------

        double IWild.Night => Core.Night;

        /// <summary>Живые и туши — в координатах области. Время у зверей своё (now): бой идёт по часам игры.</summary>
        IReadOnlyList<PreyView> IWild.Prey(double _)
        {
            prey.Clear();
            foreach (PreyView p in Core.Prey(now))
            {
                Vector2 at = data.ToArea(new Vector3((float)p.X, 0f, (float)p.Z));
                prey.Add(new PreyView { Id = p.Id, Species = p.Species, X = at.x, Z = at.y, Dead = p.Dead });
            }
            return prey;
        }

        void IWild.Bite(string id, double damage, double fromX, double fromZ, double _)
        {
            Animal a = Core.ById(id);
            if (a == null) return;
            Vector3 from = data.ToWorld((float)fromX, (float)fromZ, 0f);
            foreach (var e in Core.Hurt(a, damage, from.x, from.z, now, "predator")) Handle(e);
        }

        // ---------- для боя героя ----------

        /// <summary>Существо по его модели (null — это не существо или у вида нет поведения).</summary>
        public Animal AnimalOf(Transform body)
        {
            for (var t = body; t != null; t = t.parent)
                if (byBody.TryGetValue(t, out var a)) return a;
            return null;
        }

        /// <summary>Где зверь стоит сейчас (на земле).</summary>
        public Vector3 PlaceOf(Animal a) => new Vector3((float)a.X, GroundY((float)a.X, (float)a.Z), (float)a.Z);

        /// <summary>Имя вида (creatures.json → species → name).</summary>
        public string NameOf(Animal a) => names.TryGetValue(a.Species, out var n) && n != null ? n : a.Species;

        /// <summary>Удар героя по существу из точки from. Олень бежит, мохоспин прячется; павший роняет добычу.</summary>
        public void Hurt(Animal a, double amount, Vector3 from)
        {
            foreach (var e in Core.Hurt(a, amount, from.x, from.z, now)) Handle(e);
        }

        /// <summary>То же по модели в сцене.</summary>
        public void Hurt(Transform body, float amount, Vector3 from)
        {
            var a = AnimalOf(body);
            if (a != null) Hurt(a, amount, from);
        }

        /// <summary>Состояние на существо (горит, опутан…): из реакции заклинания. seconds — сколько держится (null — из combat.json).</summary>
        public void AddState(Animal a, string tag, double? seconds = null)
        {
            if (a.Mode != "dead") Core.AddState(a, tag, now, seconds);
        }

        /// <summary>Добыча из чужой таблицы (павший враг): key — кто пал, n — в который раз, at — где.</summary>
        public void DropLoot(string table, string key, int n, Vector3 at)
        {
            foreach (var le in Loot.DropFrom(table, key, n, at.x, at.z, now)) HandleLoot(le);
        }
    }
}
