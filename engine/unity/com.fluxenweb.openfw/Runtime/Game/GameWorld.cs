// Игра поверх ядра C# (OpenFW.Core): мир, магия и бой считает ядро — то же, что песочница и тесты (FightPlayer.cs).
// Unity только показывает и передаёт ввод. Таблицы data/*.json импорт долины кладёт в StreamingAssets/OpenFW/data.
//
// Порядок кадра — как в песочнице: магия на земле (Ground.Tick) → бой (Combat.Update: враги, герой, урон от места)
// → призванные существа (Allies.Update). Ходьба героя и каст — HeroController и HeroMagic до этого скрипта
// (DefaultExecutionOrder), поэтому бой видит героя уже на новом месте.
//
// Координаты: ядро считает в метрах схемы области (x — на восток, z — на юг от северо-западного угла),
// Unity — от центра, z на север. Перевод — ValleyData.ToArea / ToWorld.
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using UnityEngine;
using OpenFW.Core;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    /// <summary>Всё ядро для одной долины: строится в фоне при старте Play.</summary>
    public sealed class GameCore
    {
        public Area Area;
        public MagicKit Kit;
        public GroundMagic Ground;
        public Walker Walker;
        /// <summary>Полёт заклинаний: земля, вода, стволы и стены.</summary>
        public ShotPath Shots;
        public Defense Defense;
        public Combat Combat;
        public Allies Allies;
        /// <summary>Подписи над целью: урон, лечение, слова (visual.json → popups); рисует PopupView.</summary>
        public Popups Popups;
        /// <summary>Оружие в руке сейчас (HeroArms.Weapon): им держат блок, им бьют; меняется по цифрам.</summary>
        public KitWeapon Held;
        /// <summary>data/warrior.json: выносливость, рывок, блок, броня, ярость — и клавиши (keys).</summary>
        public WarriorParams Warrior;
        public WarriorKeys Keys;
        /// <summary>Вид призванных существ (data/summons.json); null — таблицы старые, существ не видно до переимпорта.</summary>
        public SummonLook SummonLook;
        /// <summary>Вещество → цвет простой фигуры существа (visual.json → materialColor).</summary>
        public readonly Dictionary<string, string> MaterialColors = new Dictionary<string, string>();
        /// <summary>data/magic/visual.json → slots.start и flight (свои поля игры в Unity).</summary>
        public List<string> StartSlots = new List<string>();
        /// <summary>Клавиша гримуара (visual.json → slots.grimoire).</summary>
        public string GrimoireKey = "KeyK";
        /// <summary>Что маг может узнать: учёба, находки, подсмотреть, опыты (data/magic/learning.json).</summary>
        public LearningRules LearningRules;
        public double FlightRange = 40, FlightSpeed = 32, AimRadius = 1.6, Cone = 70;

        /// <summary>С каким оружием герой выходит в мир (weapons.json → weapons).</summary>
        public const string StartWeapon = "SWORD";

        public static GameCore Build(string dataDir)
        {
            var files = DataFiles.FromFolder(dataDir);
            var c = new GameCore();
            c.Area = WorldData.LoadArea(files);
            TerrainParams p = WorldData.LoadTerrainParams(files);
            OpenFW.World.Terrain t = TerrainGenerator.Generate(c.Area, p);
            PropsParams pp = WorldData.LoadProps(files);
            List<Prop> props = PropPlacer.Place(c.Area, t, pp);
            c.Kit = MagicKit.Load(files);
            c.LearningRules = c.Kit.LoadLearning(files);
            c.Ground = new GroundMagic(c.Area, t, props, pp, WorldData.LoadEffects(files), c.Kit.React);
            c.Walker = new Walker(c.Area, t, p, props, pp, c.Ground);
            c.Shots = new ShotPath(t, c.Ground);
            c.Warrior = WorldData.LoadWarrior(files);
            c.Keys = WarriorKeys.From(files.Read("warrior.json")["keys"]);
            c.Defense = new Defense(c.Warrior, c.Kit.PropTags);
            c.Held = c.Kit.Arm(StartWeapon);
            var walker = c.Walker;
            c.Combat = new Combat(c.Area, WorldData.LoadCombat(files), walker, CombatTools.From(c.Kit, c.Ground, c.Defense, () => c.Held.Weapon));
            c.Allies = new Allies(c.Kit.WorldRules.Summon.Limit, (ax, az, bx, bz) => walker.CanStep(ax, az, bx, bz));

            Json visual = files.Read("magic/visual.json");
            foreach (Json s in visual["slots"]["start"].Items) c.StartSlots.Add(s.AsString);
            foreach (var kv in visual["materialColor"].Entries) c.MaterialColors[kv.Key] = kv.Value.AsString;
            if (File.Exists(Path.Combine(dataDir, "summons.json"))) c.SummonLook = SummonLook.Create(files.Read("summons.json"));
            c.Popups = new Popups(PopupRules.Create(visual["popups"]));
            if (visual["slots"]["grimoire"].IsString) c.GrimoireKey = visual["slots"]["grimoire"].AsString;
            Json f = visual["flight"];
            if (f.IsObject)
            {
                c.FlightRange = f["range"].AsNumber;
                c.FlightSpeed = f["speed"].AsNumber;
                c.AimRadius = f["aimRadius"].AsNumber;
                c.Cone = f["cone"].AsNumber;
            }
            return c;
        }
    }

    /// <summary>Клавиши воина (warrior.json → keys): рывок, блок, броня, ярость и приёмы оружия по порядку.</summary>
    public sealed class WarriorKeys
    {
        public string Dodge, Block, Armor, Inner;
        public readonly List<string> Moves = new List<string>();

        public static WarriorKeys From(Json j)
        {
            var k = new WarriorKeys { Dodge = j["dodge"].AsString, Block = j["block"].AsString, Armor = j["armor"].AsString, Inner = j["inner"].AsString };
            foreach (Json m in j["moves"].Items) k.Moves.Add(m.AsString);
            return k;
        }
    }

    [DefaultExecutionOrder(100)]
    [DisallowMultipleComponent]
    public class GameWorld : MonoBehaviour
    {
        /// <summary>Куда импорт кладёт таблицы (Editor/GameDataSync.cs).</summary>
        public static string DataDir => Path.Combine(Application.streamingAssetsPath, "OpenFW", "data");

        [Tooltip("Долина; пусто — найдётся в сцене")] public ValleyRoot valley;
        [Tooltip("Герой; пусто — найдётся в сцене")] public HeroController hero;
        [Tooltip("Блоки магии открываются по ходу игры (учёба, находки, опыты); выключено — маг знает всё, как на полигоне песочницы")] public bool progress = true;

        /// <summary>Ядро готово; до этого игра только ходит.</summary>
        public GameCore Core { get; private set; }
        /// <summary>Почему ядра нет (нет таблиц, ошибка данных) или null.</summary>
        public string Error { get; private set; }
        public ValleyData Data => valley != null ? valley.data : null;
        /// <summary>Время игры для ядра, с.</summary>
        public double Now => Time.timeAsDouble;
        /// <summary>Что случилось в бою за этот кадр — для HUD и вида.</summary>
        public readonly List<CombatEvent> Events = new List<CombatEvent>();
        public readonly List<AllyEvent> AllyEvents = new List<AllyEvent>();

        Task<GameCore> loading;
        readonly List<AllyTarget> targets = new List<AllyTarget>();
        /// <summary>Цель существ на каждого врага — один объект на всю игру: во время замаха существо помнит именно его (Allies.Update).</summary>
        readonly Dictionary<string, AllyTarget> targetOf = new Dictionary<string, AllyTarget>();

        void Awake()
        {
            if (valley == null) valley = FindAnyObjectByType<ValleyRoot>();
            if (hero == null) hero = FindAnyObjectByType<HeroController>();
            // Вид магии в мире — сам, без меню: сцены, где герой поставлен раньше, менять не нужно.
            if (GetComponent<GroundView>() == null) gameObject.AddComponent<GroundView>();
            if (GetComponent<PropViews>() == null) gameObject.AddComponent<PropViews>();
            if (GetComponent<AllyViews>() == null) gameObject.AddComponent<AllyViews>();
            string dir = DataDir;
            if (!Directory.Exists(dir))
            {
                Error = "Нет таблиц игры (" + dir + "). Переимпортируйте долину: OpenFW → Импорт долины…";
                Debug.LogWarning("[OpenFW] " + Error);
                return;
            }
            // Рельеф 2 км строится несколько секунд — в фоне, чтобы Play открылся сразу.
            loading = Task.Run(() => GameCore.Build(dir));
        }

        void Update()
        {
            if (Core == null && loading != null && loading.IsCompleted)
            {
                if (loading.IsFaulted)
                {
                    var ex = loading.Exception != null ? loading.Exception.GetBaseException() : null;
                    Error = "Ядро не собралось: " + (ex != null ? ex.Message : "неизвестная ошибка");
                    Debug.LogError("[OpenFW] " + Error + (ex != null ? "\n" + ex : ""));
                }
                else
                {
                    Core = loading.Result;
                    Debug.Log("[OpenFW] Ядро игры готово: врагов " + Core.Combat.Enemies.List.Count + ", слотов " + Core.StartSlots.Count + ".");
                }
                loading = null;
            }
            if (Core == null || hero == null || Data == null) return;
            Step(Time.deltaTime);
        }

        /// <summary>
        /// События живут до конца кадра: их добавляют и каст с мечом (HeroMagic.Update, раньше этого скрипта), и шаг мира,
        /// а читает журнал (HeroMagic.LateUpdate — тоже раньше). Чистить в Update нельзя: пропало бы «заметил вас» после удара.
        /// </summary>
        void LateUpdate()
        {
            Events.Clear();
            AllyEvents.Clear();
        }

        /// <summary>Один шаг мира — тот же порядок, что FightPlayer.Advance.</summary>
        void Step(double dt)
        {
            double now = Now;
            Vector2 at = Data.ToArea(hero.transform.position);
            Vector3 f = hero.transform.forward;
            Core.Ground.Tick(now);
            Core.Combat.Update(now, dt, at.x, at.y, f.x, -f.z, Core.Allies.List, Events);
            foreach (CombatEvent e in Events)
            {
                if (e.Hit && e.Decoy != null) Core.Allies.Hurt(e.Decoy, e.Type == CombatEventType.Attack ? e.Amount : e.Spell.Power);
                // Удар с толчком: героя отбрасывает от нападающего (по шагам ядра — не сквозь стену).
                HeroHit hit = e.HeroHit;
                if (hit != null && hit.Push > 0)
                {
                    Vector3 from = Data.ToWorld((float)hit.FromX, (float)hit.FromZ, hero.transform.position.y);
                    Vector3 away = hero.transform.position - from;
                    away.y = 0f;
                    if (away.sqrMagnitude > 1e-6f) hero.Push(away.normalized * (float)hit.Push);
                }
            }
            // Герой пал — через RespawnDelay встаёт у последней значимой точки (Hero.Safe).
            OpenFW.World.Hero h = Core.Combat.Hero;
            if (!h.Alive && h.DeathLeft(now) <= 0)
            {
                OpenFW.World.AreaPoint p = Core.Combat.Respawn();
                hero.Teleport(OnGround(p.Pos.X, p.Pos.Z) + Vector3.up * 0.1f);
            }

            List<Enemy> foes = Core.Combat.Enemies.List;
            targets.Clear();
            foreach (Enemy e in foes)
            {
                AllyTarget target;
                if (!targetOf.TryGetValue(e.Id, out target)) targetOf[e.Id] = target = new AllyTarget { Id = e.Id };
                target.X = e.X;
                target.Z = e.Z;
                target.Alive = e.Mode != EnemyMode.Dead;
                if (e.Surfaced && !e.Status.Turned) targets.Add(target);
            }
            Core.Allies.Update(now, dt, at.x, at.y, targets, AllyEvents);
            foreach (AllyEvent e in AllyEvents)
            {
                if (e.Type != AllyEventType.Strike || !e.Hit) continue;
                Enemy foe = foes.Find(q => q.Id == e.Target.Id);
                if (foe == null) continue;
                foe.Hp -= e.Damage;
                Core.Popups.Amount("ally", foe.Id, e.Damage, foe.X, foe.Z, now);
                Core.Combat.Enemies.Provoke(foe, Events);
            }
        }

        /// <summary>Точка схемы области → Unity, на земле (высота — из Terrain сцены; на льду — по воде).</summary>
        public Vector3 OnGround(double x, double z)
        {
            Vector3 p = Data.ToWorld((float)x, (float)z, 0f);
            UnityEngine.Terrain t = UnityEngine.Terrain.activeTerrain;
            if (t != null) p.y = t.SampleHeight(p) + t.transform.position.y;
            // На льду, корнях и камнях от магии — по уровню воды, а не по дну.
            if (Core != null && Core.Ground.HoldsAt(x, z)) p.y = Mathf.Max(p.y, (float)Core.Walker.Ground(x, z));
            return p;
        }

        /// <summary>Направление Unity → направление в схеме области (z на юг).</summary>
        public static Vec2 AreaDir(Vector3 d) => new Vec2(d.x, -d.z);
    }
}
