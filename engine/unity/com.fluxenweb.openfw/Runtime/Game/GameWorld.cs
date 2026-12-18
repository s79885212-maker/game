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
        public Defense Defense;
        public Combat Combat;
        public Allies Allies;
        public KitWeapon Sword;
        /// <summary>Откуда берутся блоки (learning.json): старт, учёба у точек, находки, готовые заклинания.</summary>
        public LearningRules Learning;
        public WarriorParams Warrior;
        /// <summary>warrior.json → keys: рывок, блок, броня, усиление, приёмы (коды клавиш как в браузере).</summary>
        public string DodgeKey, BlockKey, ArmorKey, InnerKey;
        public List<string> MoveKeys = new List<string>();
        /// <summary>data/magic/visual.json → slots.start и flight (свои поля игры в Unity).</summary>
        public List<string> StartSlots = new List<string>();
        public double FlightRange = 40, FlightSpeed = 32, AimRadius = 1.6, Cone = 70;
        /// <summary>data/render.json → magic: прозрачность пятен и как часто их пересобирать, с.</summary>
        public double SpotOpacity = 0.78, SpotRebuild = 0.15;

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
            c.Learning = c.Kit.LoadLearning(files);
            c.Ground = new GroundMagic(c.Area, t, props, pp, WorldData.LoadEffects(files), c.Kit.React);
            c.Walker = new Walker(c.Area, t, p, props, pp, c.Ground);
            c.Warrior = WorldData.LoadWarrior(files);
            c.Defense = new Defense(c.Warrior, c.Kit.PropTags);
            Json keys = files.Read("warrior.json")["keys"];
            c.DodgeKey = keys["dodge"].AsString;
            c.BlockKey = keys["block"].AsString;
            c.ArmorKey = keys["armor"].AsString;
            c.InnerKey = keys["inner"].AsString;
            foreach (Json k in keys["moves"].Items) c.MoveKeys.Add(k.AsString);
            c.Sword = c.Kit.Arm("SWORD");
            var walker = c.Walker;
            c.Combat = new Combat(c.Area, WorldData.LoadCombat(files), walker, CombatTools.From(c.Kit, c.Ground, c.Defense, () => c.Sword.Weapon));
            c.Allies = new Allies(c.Kit.WorldRules.Summon.Limit, (ax, az, bx, bz) => walker.CanStep(ax, az, bx, bz));

            Json visual = files.Read("magic/visual.json");
            foreach (Json s in visual["slots"]["start"].Items) c.StartSlots.Add(s.AsString);
            Json f = visual["flight"];
            if (f.IsObject)
            {
                c.FlightRange = f["range"].AsNumber;
                c.FlightSpeed = f["speed"].AsNumber;
                c.AimRadius = f["aimRadius"].AsNumber;
                c.Cone = f["cone"].AsNumber;
            }
            Json m = files.Read("render.json")["magic"];
            if (m.IsObject)
            {
                c.SpotOpacity = m["opacity"].AsNumber;
                c.SpotRebuild = m["rebuild"].AsNumber;
            }
            return c;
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

        void Awake()
        {
            if (valley == null) valley = FindAnyObjectByType<ValleyRoot>();
            if (hero == null) hero = FindAnyObjectByType<HeroController>();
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
            Events.Clear();
            AllyEvents.Clear();
            if (Core == null || hero == null || Data == null) return;
            Step(Time.deltaTime);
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
                if (e.Surfaced && !e.Status.Turned) targets.Add(new AllyTarget { Id = e.Id, X = e.X, Z = e.Z, Alive = e.Mode != EnemyMode.Dead });
            }
            Core.Allies.Update(now, dt, at.x, at.y, targets, AllyEvents);
            foreach (AllyEvent e in AllyEvents)
            {
                if (e.Type != AllyEventType.Strike || !e.Hit) continue;
                Enemy foe = foes.Find(q => q.Id == e.Target.Id);
                if (foe == null) continue;
                foe.Hp -= e.Damage;
                Core.Combat.Enemies.Provoke(foe, Events);
            }
        }

        /// <summary>Точка схемы области → Unity, на земле (высота — из Terrain сцены).</summary>
        public Vector3 OnGround(double x, double z)
        {
            Vector3 p = Data.ToWorld((float)x, (float)z, 0f);
            UnityEngine.Terrain t = UnityEngine.Terrain.activeTerrain;
            if (t != null) p.y = t.SampleHeight(p) + t.transform.position.y;
            return p;
        }

        /// <summary>Направление Unity → направление в схеме области (z на юг).</summary>
        public static Vec2 AreaDir(Vector3 d) => new Vec2(d.x, -d.z);
    }
}
