// Магия и оружие героя в игре: клавиши слотов (data/magic/visual.json → slots.keys) колдуют заклинания из slots.start,
// левая кнопка мыши — удар мечом. Всё число считает ядро:
//   Mastery.CastAsMage — стабильность, сбой, цена с мастерством мага; Caster — запас маны;
//   Scene.Kinds / Scene.Bet / kit.React — что заклинание делает с целью и реакции меток;
//   GroundMagic.Cast — след на земле; Allies.Call — призыв; Mastery.Practice — мастерство растёт от практики.
// Здесь — ввод, каст и полёт (как web/scene.js → playCast, но проще: одна цель, без цепей молнии): заклинание летит туда,
// куда смотрит камера, и упирается в землю, воду, стволы и стены (ShotPath). Что оно делает, долетев, и меч — HeroMagic.Hits.cs.
using System.Collections.Generic;
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(50)]
    [RequireComponent(typeof(HeroController))]
    public partial class HeroMagic : MonoBehaviour
    {
        /// <summary>Заклинание в полёте.</summary>
        sealed class Flight
        {
            public SceneCast Cast;
            public string Chain;
            public Vector3 Pos, Dir;
            public float Left;
            /// <summary>Наведённое на врага — летит за ним; null — по прямой.</summary>
            public Enemy Target;
            /// <summary>Наведённое на мирного зверя (врага впереди не было).</summary>
            public Animal Prey;
            public Transform Look;
            /// <summary>Что получилось и чем колдовали — для опытов (открывают блоки), когда долетит.</summary>
            public CastFacts Facts;
        }

        [Tooltip("Игра; пусто — найдётся в сцене")] public GameWorld game;
        [Tooltip("Вид полёта; пусто — найдётся в сцене")] public SpellLook look;
        [Tooltip("С какой высоты над землёй вылетает заклинание, м")] public float handHeight = 1.3f;

        public readonly GameLog Log = new GameLog();
        /// <summary>Запас маны (null — ядро ещё грузится).</summary>
        public Caster Pool { get; private set; }
        public MageState Mage { get; private set; }
        /// <summary>Оружие и тело героя: приёмы, мастерство, ярость, зачарование (null — ядро ещё грузится).</summary>
        public HeroArms Arms { get; private set; }
        /// <summary>Слоты: запись заклинания и его вид без мастерства — для HUD (имя, цена).</summary>
        public readonly List<string> Slots = new List<string>();
        public readonly List<SceneCast> SlotInfo = new List<SceneCast>();
        public IReadOnlyList<string> SlotKeys => keys;
        /// <summary>До какого времени герой занят кастом или замахом.</summary>
        public double BusyUntil { get; private set; }

        // Выше этого над землёй снаряд пролетает над врагами, м.
        const float TouchHeight = 2.5f;

        HeroController hero;
        SlashView slash;
        GameCore core;
        readonly List<string> keys = new List<string>();
        readonly List<Flight> flights = new List<Flight>();
        // Каст идёт CastTime секунд, потом заклинание срывается с рук.
        SceneCast charging;
        string chargingChain;

        void Awake()
        {
            hero = GetComponent<HeroController>();
            if (game == null) game = FindAnyObjectByType<GameWorld>();
            if (look == null) look = FindAnyObjectByType<SpellLook>();
            if (GetComponent<AimMarker>() == null) gameObject.AddComponent<AimMarker>();
            // Вид воина: взмахи, стрелы, искры и ярость — сами, без меню (сцены, где герой поставлен раньше, менять не нужно).
            slash = GetComponent<SlashView>() != null ? GetComponent<SlashView>() : gameObject.AddComponent<SlashView>();
            if (GetComponent<RageView>() == null) gameObject.AddComponent<RageView>();
            // Гримуар (K) и круг заклинаний (Tab) — тоже сами.
            if (GetComponent<GrimoireView>() == null) gameObject.AddComponent<GrimoireView>();
            if (GetComponent<PopupView>() == null) gameObject.AddComponent<PopupView>();
        }

        void Update()
        {
            if (core == null)
            {
                if (game == null || game.Core == null) return;
                Init(game.Core);
            }
            double now = game.Now;
            SyncSlots();
            BookTick(now);
            WarriorTick(now);
            bool can = CanAct();
            if (can)
            {
                for (int i = 0; i < Slots.Count && i < keys.Count; i++)
                {
                    if (Slots[i] != null && HeroInput.Pressed(keys[i])) Begin(Slots[i], SlotReady[i], now);
                }
            }
            WarriorInput(now, can);
            if (!core.Combat.Hero.Alive) charging = null; // пал, не договорив
            if (charging != null && now >= BusyUntil) Release(now);
            for (int i = flights.Count - 1; i >= 0; i--)
            {
                if (Fly(flights[i], Time.deltaTime, now)) continue;
                if (look != null) look.Hide(flights[i].Look);
                flights.RemoveAt(i);
            }
            FoesTick(Time.deltaTime, now);
            Log.Prune();
        }

        /// <summary>Колдовать слот (как клавиша): для круга на Tab, гримуара и проверок. false — сейчас нельзя.</summary>
        public bool CastSlot(int slot)
        {
            if (core == null || slot < 0 || slot >= Slots.Count || Slots[slot] == null || !CanAct()) return false;
            Begin(Slots[slot], SlotReady[slot], game.Now);
            return charging != null;
        }

        /// <summary>Колдовать запись из гримуара. ready — готовое (свиток): можно с незнакомыми блоками, но слабее. false — сейчас нельзя.</summary>
        public bool CastChain(string chain, bool ready)
        {
            if (core == null) return false;
            if (!CanAct())
            {
                Log.Add("Сейчас колдовать нельзя", Palette.Warn);
                return false;
            }
            Begin(chain, ready, game.Now);
            return charging != null;
        }

        /// <summary>Ударить оружием в руке (как ЛКМ; slot — приём: 0 — обычный, дальше F Z H). false — сейчас нельзя.</summary>
        public bool Swing(int slot = 0)
        {
            if (core == null || charging != null || !CanAct()) return false;
            Strike(slot, game.Now);
            return true;
        }

        bool CanAct()
        {
            OpenFW.World.Hero h = core.Combat.Hero;
            return h.Alive && h.Status.Act && !h.Status.Paused && game.Now >= BusyUntil;
        }

        /// <summary>Что случилось в бою за кадр (GameWorld.Update уже прошёл) — в журнал.</summary>
        void LateUpdate()
        {
            if (core == null) return;
            bool alive = core.Combat.Hero.Alive;
            if (alive && !wasAlive) Log.Add("Вы снова на ногах: " + core.Combat.Hero.Safe.Name, Palette.Good);
            wasAlive = alive;
            RememberFallen(game.Now);
            foreach (CombatEvent e in game.Events)
            {
                switch (e.Type)
                {
                    case CombatEventType.HeroHit:
                        HeroHit h = e.HeroHit;
                        Defended(h.Defense, game.Now);
                        Vector2 me = ToArea(transform.position);
                        core.Popups.Amount("taken", "hero", h.Amount, me.x, me.y, game.Now);
                        if (h.Defense != DefenseOutcome.Hit) core.Popups.Word(h.Defense.ToString().ToLowerInvariant(), null, me.x, me.y, game.Now);
                        foreach (string r in h.Reactions) core.Popups.Word("react", r + "!", me.x, me.y, game.Now);
                        string got = h.From + ": −" + System.Math.Round(h.Amount * 10) / 10;
                        if (h.Defense != DefenseOutcome.Hit) got += " (" + h.Defense + ")";
                        if (h.Reactions.Count > 0) got += " · " + string.Join(", ", h.Reactions);
                        Log.Add(got, Palette.Bad);
                        break;
                    case CombatEventType.Die:
                        if (e.Enemy == null) Log.Add("Вы пали…", Palette.Bad);
                        else
                        {
                            Log.Add(e.Enemy.Kind.Name + " повержен", Palette.Good);
                            core.Popups.Word("dead", null, e.Enemy.X, e.Enemy.Z, game.Now);
                            EnemyLoot(e.Enemy);
                        }
                        break;
                    case CombatEventType.Windup:
                        if (e.Enemy != null && e.Enemy.Action != null && e.Enemy.Action.Spell != null)
                        {
                            Seen(e.Enemy);
                            FoeCharging(e.Enemy, game.Now);
                        }
                        break;
                    case CombatEventType.Cast:
                        FoeCast(e, game.Now);
                        break;
                    case CombatEventType.Attack:
                        FoeStruck(e, game.Now);
                        break;
                    case CombatEventType.Dot:
                        Smoulder(e, game.Now);
                        break;
                    case CombatEventType.Interrupt:
                        core.Popups.Word("interrupt", null, e.Enemy.X, e.Enemy.Z, game.Now);
                        break;
                    case CombatEventType.Turned:
                        core.Popups.Word(e.On ? "turned" : "freed", null, e.Enemy.X, e.Enemy.Z, game.Now);
                        break;
                    case CombatEventType.Notice:
                        if (e.Enemy != null) Log.Add(e.Enemy.Kind.Name + " заметил вас", Palette.Warn);
                        break;
                    case CombatEventType.Feed:
                        core.Popups.Word("react", "ест", e.Enemy.X, e.Enemy.Z, game.Now);
                        break;
                    case CombatEventType.Discover:
                        if (e.Point != null) Log.Add("Точка возрождения: " + e.Point.Name, Palette.Info);
                        break;
                }
            }
        }

        bool wasAlive = true;

        void Init(GameCore c)
        {
            core = c;
            MagicKit kit = c.Kit;
            // Мастерство, стиль и тело — с прошлой игры (нет файла или он испорчен — новый герой).
            ProgressSave saved = saveGrimoire ? ProgressStore.Load(kit) : ProgressSave.Fresh(kit);
            Mage = saved.Mage;
            Pool = new Caster(kit.Pool(Mastery.Stats(Mage, kit.MasteryRules).Level));
            Arms = new HeroArms(kit, c.Defense, c.Warrior, c.Held.Weapon.Id, () => Mage.Talent, saved.Arms, saved.Growth);
            worn = saved.Items;
            RefreshGear(game.Now);
            savedProgress = saved.ToText();
            slash.Setup(c.Warrior);
            keys.AddRange(kit.VisualRules.SlotKeys);
            InitBook(c);
            WildInit();
            Log.Add("Магия готова: " + string.Join(" ", keys.ConvertAll(k => k.Replace("Key", ""))) + " — слоты, " + KeyName(c.GrimoireKey) + " — гримуар, " + KeyName(kit.VisualRules.RadialKey) + " — круг, ЛКМ — удар, " + KeyName(c.Keys.Moves) + " — приёмы, " + KeyName(c.Keys.Dodge) + " — рывок, " + KeyName(c.Keys.Block) + " — блок, " + KeyName(c.Keys.Armor) + " — броня, " + KeyName(c.Keys.Inner) + " — ярость, 1–9 — оружие.", Palette.Info);
        }

        // ---------- каст ----------

        void Begin(string chain, bool ready, double now)
        {
            if (charging != null) return;
            MagicKit kit = core.Kit;
            if (string.IsNullOrWhiteSpace(chain))
            {
                Log.Add("Нечего колдовать — соберите заклинание в гримуаре", Palette.Info);
                return;
            }
            // Своё заклинание — только из изученных блоков; готовое (свиток) можно и с незнакомыми, но слабее.
            List<string> unknown = ready ? new List<string>() : Grimoire.Unknown(chain);
            if (unknown.Count > 0)
            {
                Log.Add("Не изучено: " + string.Join(", ", unknown.ConvertAll(Grimoire.BlockName)) + " — " + Grimoire.Hint(unknown[0], PointName, EnemyName), Palette.Warn);
                return;
            }
            // Руки заняты двуручным без посоха — стабильность ниже (HeroMagic.Items.cs), как в песочнице.
            var options = new CastOptions { Seed = Random.Range(0, int.MaxValue), Gear = Gear, Penalty = ready ? core.LearningRules.ReadyPenalty : null };
            SpellCast spell = Mastery.CastAsMage(chain, Mage, kit.Book, kit.MasteryRules, options);
            SceneCast sc = kit.ToScene(spell);
            if (sc.Aim == null && sc.Teleport)
            {
                Log.Add("Переноситься некуда — добавьте направление", Palette.Info);
                return;
            }
            CastCheck can = Pool.Check(sc.Cost, now);
            if (!can.Ok)
            {
                Log.Add(can.Why, Palette.Warn);
                return;
            }
            if (core.Combat.Hero.Status.Spells <= 0)
            {
                Log.Add("Антимагия: колдовать нельзя", Palette.Warn);
                return;
            }
            Pool.Spend(sc.Cost, now);
            if (spell.Failure != null) Log.Add("⚠ Сбой: " + spell.Failure.Kind.Name + " — " + spell.Failure.Text, Palette.Warn);
            charging = sc;
            chargingChain = chain;
            chargingFacts = FactsOf(spell);
            BusyUntil = now + sc.CastTime;
        }

        void Release(double now)
        {
            SceneCast sc = charging;
            string chain = chargingChain;
            CastFacts facts = chargingFacts;
            charging = null;
            // На оружие: заклинание ложится на клинок и держится секунды — без полёта и цели.
            if (sc.Aim == "weapon")
            {
                Imbue(sc, chain, now, facts);
                return;
            }
            if (sc.Visual == null)
            {
                Log.Add("Руны рассыпались — заклинание не вышло", Palette.Warn);
                return;
            }
            if (sc.Empty)
            {
                Log.Add(Name(sc) + ": ничего не случилось", Palette.Info);
                return;
            }
            Vector3 hand = transform.position + Vector3.up * handHeight;
            if (sc.Aim == null)
            {
                OnSelf(sc, now);
                Practice(chain, Place(transform.position), "self", facts);
                return;
            }
            Vector3 dir = hero.LookDir;
            hero.Face(dir);
            Enemy target = null;
            Animal prey = null;
            if (sc.Aim == "enemy")
            {
                target = Nearest(transform.position, Flat(dir), (float)core.FlightRange, (float)core.Cone);
                if (target == null) prey = NearestWild(Flat(dir), core.FlightRange, core.Cone);
                if (target == null && prey == null) Log.Add("Нет цели впереди — летит, куда смотрите", Palette.Info);
            }
            else if (sc.Visual.Geometry == "projectile")
            {
                // Снаряд «Вперёд»: враг на линии взгляда — летит в него, а не в землю перед ним. Стена и прочее — куда смотрите.
                Enemy e = OnLine(hand, dir);
                Animal a = e == null ? WildOnLine(hand, dir) : null;
                if (e != null) dir = Chest(e) - hand;
                else if (a != null) dir = Chest(a) - hand;
            }
            dir.Normalize();
            var f = new Flight { Cast = sc, Chain = chain, Pos = hand, Dir = dir, Left = (float)core.FlightRange, Target = target, Prey = prey, Facts = facts };
            if (look != null) f.Look = look.Show(sc.Visual, hand);
            flights.Add(f);
        }

        /// <summary>Куда сейчас упадёт заклинание «Вперёд» без врага на линии — для метки на земле. false — целиться нельзя.</summary>
        public bool Aim(out ShotEnd end)
        {
            end = default(ShotEnd);
            if (core == null || !core.Combat.Hero.Alive) return false;
            end = Trace(transform.position + Vector3.up * handHeight, hero.LookDir, (float)core.FlightRange);
            return true;
        }

        /// <summary>Точка полёта из ядра → Unity.</summary>
        public Vector3 ToScene(ShotEnd e) => game.Data.ToWorld((float)e.X, (float)e.Z, (float)e.Y);

        ShotEnd Trace(Vector3 from, Vector3 dir, float range)
        {
            Vector2 a = ToArea(from);
            return core.Shots.Trace(a.x, from.y, a.y, dir.x, dir.y, -dir.z, range);
        }

        /// <summary>Шаг полёта; false — долетело (попало или упало). Шагами не длиннее ShotPath.Step: при низкой частоте кадров не проскочит ствол.</summary>
        bool Fly(Flight f, float dt, double now)
        {
            if (f.Target != null && f.Target.Mode != EnemyMode.Dead)
            {
                Vector3 d = Chest(f.Target) - f.Pos;
                if (d.sqrMagnitude > 1e-4f) f.Dir = d.normalized;
            }
            else if (f.Prey != null && f.Prey.Mode != "dead")
            {
                Vector3 d = Chest(f.Prey) - f.Pos;
                if (d.sqrMagnitude > 1e-4f) f.Dir = d.normalized;
            }
            float left = Mathf.Min(f.Left, (float)core.FlightSpeed * dt);
            f.Left -= left;
            while (left > 0f)
            {
                float step = Mathf.Min(left, (float)ShotPath.Step);
                left -= step;
                ShotEnd end = Trace(f.Pos, f.Dir, step);
                f.Pos = ToScene(end);
                Enemy hit = Touching(f.Pos, (float)core.AimRadius);
                if (hit != null)
                {
                    HitEnemy(f, hit, now);
                    return false;
                }
                Animal beast = TouchingWild(f.Pos, (float)core.AimRadius);
                if (beast != null)
                {
                    HitWild(f, beast, now);
                    return false;
                }
                if (end.Hit)
                {
                    Land(f, now);
                    return false;
                }
            }
            if (look != null) look.Move(f.Look, f.Pos, f.Dir);
            if (f.Left > 0f) return true;
            Land(f, now);
            return false;
        }

        // ---------- поиск целей ----------

        /// <summary>Ближайший живой враг впереди: в конусе cone градусов и не дальше range.</summary>
        Enemy Nearest(Vector3 from, Vector3 dir, float range, float cone)
        {
            Vector2 a = ToArea(from);
            double fx = dir.x, fz = -dir.z, minCos = System.Math.Cos(cone * System.Math.PI / 360);
            Enemy best = null;
            double bestD = range;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Dead || !e.Surfaced) continue;
                double dx = e.X - a.x, dz = e.Z - a.y, d = Geo.Hypot(dx, dz);
                if (d > bestD || d < 1e-6) continue;
                if ((dx * fx + dz * fz) / d < minCos) continue;
                best = e;
                bestD = d;
            }
            return best;
        }

        /// <summary>Середина врага.</summary>
        Vector3 Chest(Enemy e) => game.OnGround(e.X, e.Z) + Vector3.up;

        /// <summary>
        /// Ближайший враг на линии взгляда: не дальше AimRadius от неё сбоку, не выше и не ниже половины конуса Cone
        /// (смотрите под ноги — значит, целитесь в землю) и не за стеной.
        /// </summary>
        Enemy OnLine(Vector3 hand, Vector3 dir)
        {
            Vector3 flat = Flat(dir);
            float radius = (float)core.AimRadius, best = (float)core.FlightRange;
            Enemy found = null;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Dead || !e.Surfaced) continue;
                Vector3 to = Chest(e) - hand;
                float along = Vector3.Dot(to, flat);
                if (along <= 0f || along >= best) continue;
                Vector3 side = to - flat * along;
                side.y = 0f;
                if (side.magnitude > radius || Vector3.Angle(dir, to) > (float)core.Cone / 2f) continue;
                if (Trace(hand, to, Mathf.Max(0f, to.magnitude - radius)).Hit) continue;
                found = e;
                best = along;
            }
            return found;
        }

        /// <summary>Враг, которого касается точка полёта: по земле — radius, по высоте — не выше роста над ним.</summary>
        Enemy Touching(Vector3 p, float radius)
        {
            Vector2 a = ToArea(p);
            if (p.y > core.Shots.Top(a.x, a.y) + TouchHeight) return null;
            foreach (Enemy e in core.Combat.Enemies.List)
            {
                if (e.Mode == EnemyMode.Dead || !e.Surfaced) continue;
                if (Geo.Hypot(e.X - a.x, e.Z - a.y) <= radius) return e;
            }
            return null;
        }

        // ---------- мелочи ----------

        Vector2 ToArea(Vector3 p) => game.Data.ToArea(p);

        string Place(Vector3 at)
        {
            SurfaceInfo s = game.Data.SurfaceAt(at);
            return s != null ? s.id : "ground";
        }

        /// <summary>Имя заклинания для журнала: шаги ядра («Пламя → Шар → Бросить»).</summary>
        static string Name(SceneCast sc) => sc.Chain;

        static Vector3 Flat(Vector3 v)
        {
            v.y = 0f;
            return v.sqrMagnitude > 1e-6f ? v.normalized : Vector3.forward;
        }
    }

    /// <summary>Цвета журнала.</summary>
    public static class Palette
    {
        public static readonly Color Info = new Color(0.78f, 0.82f, 0.9f);
        public static readonly Color Warn = new Color(1f, 0.72f, 0.35f);
        public static readonly Color Hit = new Color(1f, 0.55f, 0.4f);
        public static readonly Color Good = new Color(0.45f, 0.88f, 0.5f);
        public static readonly Color Bad = new Color(1f, 0.35f, 0.35f);
    }
}
