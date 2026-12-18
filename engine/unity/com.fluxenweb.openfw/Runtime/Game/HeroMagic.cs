// Магия и оружие героя в игре: клавиши слотов (data/magic/visual.json → slots.keys) колдуют заклинания из slots.start,
// оружие — HeroWarrior. Всё число считает ядро:
//   Mastery.CastAsMage — стабильность, сбой, цена с мастерством мага; Caster — запас маны;
//   Scene.Kinds / Scene.Bet / kit.React — что заклинание делает с целью и реакции меток;
//   GroundMagic.Cast — след на земле; Allies.Call — призыв; Mastery.Practice — мастерство растёт от практики.
// Здесь — только куда летит и в кого попало (как web/scene.js → playCast, но проще: одна цель, без цепей молнии).
using System.Collections.Generic;
using UnityEngine;
using OpenFW.Spell;
using OpenFW.World;

namespace OpenFW.Game
{
    [DefaultExecutionOrder(50)]
    [RequireComponent(typeof(HeroController))]
    public class HeroMagic : MonoBehaviour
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
            public Transform Look;
        }

        [Tooltip("Игра; пусто — найдётся в сцене")] public GameWorld game;
        [Tooltip("Вид полёта; пусто — найдётся в сцене")] public SpellLook look;
        [Tooltip("С какой высоты над землёй вылетает заклинание, м")] public float handHeight = 1.3f;

        public readonly GameLog Log = new GameLog();
        /// <summary>Запас маны (null — ядро ещё грузится).</summary>
        public Caster Pool { get; private set; }
        public MageState Mage { get; private set; }
        /// <summary>Слоты: запись заклинания и его вид без мастерства — для HUD (имя, цена).</summary>
        public readonly List<string> Slots = new List<string>();
        public readonly List<SceneCast> SlotInfo = new List<SceneCast>();
        public IReadOnlyList<string> SlotKeys => keys;
        /// <summary>Растёт, когда слоты меняются (гримуар) — HUD пересобирает их текст.</summary>
        public int SlotsVersion { get; private set; }
        /// <summary>Что маг знает: блоки и готовые заклинания (learning.json → start, дальше — учёба и находки).</summary>
        public KnowledgeState Knowledge { get; private set; }
        /// <summary>Растёт, когда маг узнал новое — гримуар пересобирает палитру.</summary>
        public int KnowledgeVersion { get; private set; }
        /// <summary>До какого времени герой занят кастом или замахом.</summary>
        public double BusyUntil { get; set; }
        /// <summary>Идёт каст (руки заняты).</summary>
        public bool Charging => charging != null;

        HeroController hero;
        GameCore core;
        readonly List<string> keys = new List<string>();
        readonly List<Flight> flights = new List<Flight>();
        // Точки, где учат или что-то лежит (learning.json → teach, find): id и место в схеме области.
        readonly List<(string id, Vector2 at)> giftPoints = new List<(string id, Vector2 at)>();
        // Каст идёт CastTime секунд, потом заклинание срывается с рук.
        SceneCast charging;
        string chargingChain;

        void Awake()
        {
            hero = GetComponent<HeroController>();
            if (game == null) game = FindAnyObjectByType<GameWorld>();
            if (look == null) look = FindAnyObjectByType<SpellLook>();
        }

        void Update()
        {
            if (core == null)
            {
                if (game == null || game.Core == null) return;
                Init(game.Core);
            }
            double now = game.Now;
            if (CanAct())
            {
                for (int i = 0; i < Slots.Count && i < keys.Count; i++)
                {
                    if (HeroInput.Pressed(keys[i])) Begin(Slots[i], now, false);
                }
            }
            if (charging != null && now >= BusyUntil) Release(now);
            for (int i = flights.Count - 1; i >= 0; i--)
            {
                if (Fly(flights[i], Time.deltaTime, now)) continue;
                if (look != null) look.Hide(flights[i].Look);
                flights.RemoveAt(i);
            }
            Visit();
            Log.Prune();
        }

        /// <summary>Герой подошёл к точке учёбы или находки (ближе visitRadius) — новые блоки и готовые заклинания.</summary>
        void Visit()
        {
            Vector2 me = ToArea(transform.position);
            float r = (float)core.Learning.VisitRadius;
            foreach (var (id, at) in giftPoints)
            {
                if ((at - me).sqrMagnitude > r * r || Knowledge.Visited.Contains(id)) continue;
                Learned got = Learning.Visit(Knowledge, id, core.Learning);
                if (got.Blocks.Count == 0 && got.Ready.Count == 0) continue;
                KnowledgeVersion++;
                foreach (string t in got.Text) Log.Add("📖 " + t, Palette.Good);
                if (got.Blocks.Count > 0) Log.Add("Новые блоки: " + string.Join(", ", got.Blocks.ConvertAll(b => core.Kit.Book.Get(b)?.Name ?? b)), Palette.Good);
            }
        }

        /// <summary>Положить заклинание в слот (гримуар). Слоты — по числу клавиш.</summary>
        public void SetSlot(int slot, string chain)
        {
            if (core == null || slot < 0 || slot >= keys.Count || string.IsNullOrEmpty(chain)) return;
            while (Slots.Count <= slot)
            {
                Slots.Add(chain);
                SlotInfo.Add(core.Kit.Cast(chain));
            }
            Slots[slot] = chain;
            SlotInfo[slot] = core.Kit.Cast(chain);
            SlotsVersion++;
        }

        /// <summary>Колдовать слот (как клавиша): для круга на Tab, гримуара и проверок. false — сейчас нельзя.</summary>
        public bool CastSlot(int slot)
        {
            if (core == null || slot < 0 || slot >= Slots.Count || !CanAct()) return false;
            Begin(Slots[slot], game.Now, false);
            return charging != null;
        }

        /// <summary>
        /// Колдовать запись из гримуара. own — своё заклинание: только из изученных блоков; иначе — готовое
        /// (свиток, слот): незнакомые блоки можно, но со штрафом learning.json → ready.penalty. false — сейчас нельзя.
        /// </summary>
        public bool CastChain(string chain, bool own = true)
        {
            if (core == null || string.IsNullOrEmpty(chain) || !CanAct()) return false;
            Begin(chain, game.Now, own);
            return charging != null;
        }

        /// <summary>Свободен ли маг: жив, не оглушён, не колдует (оружие ждёт тот же BusyUntil).</summary>
        public bool CanAct()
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
            foreach (AllyEvent a in game.AllyEvents)
            {
                if (a.Type == AllyEventType.Gone) Log.Add(a.Ally.Spec.Name + (a.Why == GoneWhy.Killed ? " пало" : " исчезло"), Palette.Info);
            }
            foreach (CombatEvent e in game.Events)
            {
                switch (e.Type)
                {
                    case CombatEventType.HeroHit:
                        HeroHit h = e.HeroHit;
                        string got = h.From + ": −" + System.Math.Round(h.Amount * 10) / 10;
                        if (h.Defense != DefenseOutcome.Hit) got += " (" + h.Defense + ")";
                        if (h.Reactions.Count > 0) got += " · " + string.Join(", ", h.Reactions);
                        Log.Add(got, Palette.Bad);
                        break;
                    case CombatEventType.Die:
                        if (e.Enemy == null) Log.Add("Вы пали…", Palette.Bad);
                        else Log.Add(e.Enemy.Kind.Name + " повержен", Palette.Good);
                        break;
                    case CombatEventType.Notice:
                        if (e.Enemy != null) Log.Add(e.Enemy.Kind.Name + " заметил вас", Palette.Warn);
                        break;
                    case CombatEventType.Attack:
                        if (e.Decoy != null && e.Hit) Log.Add(e.Enemy.Kind.Name + " бьёт ваше существо: −" + System.Math.Round(e.Amount), Palette.Warn);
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
            Mage = Mastery.NewMage(kit.MasteryRules);
            Pool = new Caster(kit.Pool(Mastery.Stats(Mage, kit.MasteryRules).Level));
            keys.AddRange(kit.VisualRules.SlotKeys);
            Knowledge = Learning.New(c.Learning);
            foreach (OpenFW.World.AreaPoint p in c.Area.Points)
            {
                if (c.Learning.Teach.Exists(g => g.Point == p.Id) || c.Learning.Find.Exists(g => g.Point == p.Id)) giftPoints.Add((p.Id, new Vector2((float)p.Pos.X, (float)p.Pos.Z)));
            }
            foreach (string chain in c.StartSlots)
            {
                Slots.Add(chain);
                SlotInfo.Add(kit.Cast(chain));
            }
            Log.Add("Магия готова: " + string.Join(" ", keys.ConvertAll(k => k.Replace("Key", ""))) + " — слоты.", Palette.Info);
        }

        // ---------- каст ----------

        void Begin(string chain, double now, bool own)
        {
            if (charging != null) return;
            MagicKit kit = core.Kit;
            List<string> unknown = Learning.Unknown(Knowledge, chain, kit.Book);
            if (own && unknown.Count > 0)
            {
                Log.Add("Не изучено: " + string.Join(", ", unknown.ConvertAll(b => kit.Book.Get(b)?.Name ?? b)), Palette.Warn);
                return;
            }
            // Готовое с незнакомыми блоками — со штрафом (слабее, дороже, менее устойчиво).
            var options = new CastOptions { Seed = Random.Range(0, int.MaxValue), Penalty = unknown.Count > 0 ? core.Learning.ReadyPenalty : null };
            SpellCast spell = Mastery.CastAsMage(chain, Mage, kit.Book, kit.MasteryRules, options);
            SceneCast sc = kit.ToScene(spell);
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
            BusyUntil = now + sc.CastTime;
        }

        void Release(double now)
        {
            SceneCast sc = charging;
            string chain = chargingChain;
            charging = null;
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
                Practice(chain, Place(transform.position), "self");
                return;
            }
            if (sc.Aim == "weapon")
            {
                Log.Add("Зачарование оружия в Unity — следующим шагом", Palette.Info);
                return;
            }
            Vector3 dir = Flat(transform.forward);
            Enemy target = null;
            if (sc.Aim == "enemy" || sc.Aim == "chosen")
            {
                target = Nearest(transform.position, dir, (float)core.FlightRange, (float)core.Cone);
                if (target == null) Log.Add("Нет цели впереди — летит прямо", Palette.Info);
            }
            var f = new Flight { Cast = sc, Chain = chain, Pos = hand, Dir = dir, Left = (float)core.FlightRange, Target = target };
            if (look != null) f.Look = look.Show(sc.Visual, hand);
            flights.Add(f);
        }

        /// <summary>Шаг полёта; false — долетело (попало или упало).</summary>
        bool Fly(Flight f, float dt, double now)
        {
            if (f.Target != null && f.Target.Mode != EnemyMode.Dead)
            {
                Vector3 to = game.OnGround(f.Target.X, f.Target.Z) + Vector3.up * 1f;
                Vector3 d = to - f.Pos;
                if (d.sqrMagnitude > 1e-4f) f.Dir = d.normalized;
            }
            float step = Mathf.Min(f.Left, (float)core.FlightSpeed * dt);
            f.Pos += f.Dir * step;
            f.Left -= step;
            if (look != null) look.Move(f.Look, f.Pos, f.Dir);

            Enemy hit = Touching(f.Pos, (float)core.AimRadius);
            if (hit != null)
            {
                HitEnemy(f, hit, now);
                return false;
            }
            Vector2 fa = ToArea(f.Pos);
            Vector3 ground = game.OnGround(fa.x, fa.y);
            if (f.Pos.y <= ground.y || f.Left <= 0f)
            {
                Land(f, ground, now);
                return false;
            }
            return true;
        }

        /// <summary>Заклинание упало на землю: след в мире, призыв — здесь.</summary>
        void Land(Flight f, Vector3 at, double now)
        {
            SceneCast sc = f.Cast;
            Vector2 a = ToArea(at);
            if (sc.Impact != null) core.Ground.Cast(sc.Impact, new Vec2(a.x, a.y), GameWorld.AreaDir(f.Dir), now);
            if (sc.Summon != null) Summon(sc, a, now);
            if (look != null) look.Burst(sc.Visual, at);
            Practice(f.Chain, Place(at), null);
        }

        void HitEnemy(Flight f, Enemy e, double now)
        {
            SceneCast sc = f.Cast;
            MagicKit kit = core.Kit;
            Enemies enemies = core.Combat.Enemies;
            var tags = new List<string>(e.Tags);
            tags.AddRange(e.States.Tags);
            SceneBet bet = Scene.Bet(sc, kit.WorldRules, tags);
            double bonus = 0;
            var reacted = new List<string>();
            foreach (TagReaction r in kit.React(sc.Impact != null ? sc.Impact.Tags : new List<string>(), tags))
            {
                bonus += r.PowerBonus;
                reacted.Add(r.Name);
                foreach (string add in r.Adds) enemies.AddState(e, add, now);
            }
            double amount = System.Math.Round((sc.PowerPerTarget + bonus) * bet.Mul * 10) / 10;
            List<string> kinds = Scene.Kinds(sc);
            string what = Name(sc) + " → " + e.Kind.Name;
            if (kinds.Contains("support"))
            {
                e.Hp = System.Math.Min(e.MaxHp, e.Hp + amount);
                what += ": +" + amount + " (лечит врага)";
            }
            else if (amount > 0)
            {
                e.Hp -= amount;
                what += ": −" + amount;
            }
            foreach (string state in sc.Applies)
            {
                if (sc.Charm != null && state == sc.Charm.State && e.Hp > sc.Charm.MaxHp)
                {
                    what += " · сопротивляется подчинению";
                    continue;
                }
                double? seconds = sc.TimeStop != null && state == sc.TimeStop.State ? sc.TimeStop.Seconds : (double?)null;
                enemies.AddState(e, state, now, seconds);
            }
            if (sc.Dispel != null && !sc.Dispel.Self) enemies.Dispel(e, sc.Dispel.States, now, out _);
            if (reacted.Count > 0) what += " · " + string.Join(", ", reacted);
            if (!bet.Met && sc.Condition != null) what += " · ✗ " + sc.Condition.Name;
            enemies.Provoke(e, game.Events);
            Log.Add(what, Palette.Hit);

            Vector3 at = game.OnGround(e.X, e.Z);
            if (sc.Impact != null) core.Ground.Cast(sc.Impact, new Vec2(e.X, e.Z), GameWorld.AreaDir(f.Dir), now);
            if (sc.Summon != null) Summon(sc, new Vector2((float)e.X, (float)e.Z), now);
            if (look != null) look.Burst(sc.Visual, at + Vector3.up);
            Practice(f.Chain, Place(at), e.Kind.Id);
        }

        /// <summary>Заклинание без направления — на себя: лечит, ставит свои состояния, зовёт существо.</summary>
        void OnSelf(SceneCast sc, double now)
        {
            OpenFW.World.Hero h = core.Combat.Hero;
            List<string> kinds = Scene.Kinds(sc);
            string what = Name(sc);
            if (kinds.Contains("support") && sc.PowerPerTarget > 0)
            {
                h.Heal(sc.PowerPerTarget);
                what += ": +" + System.Math.Round(sc.PowerPerTarget * 10) / 10 + " здоровья";
            }
            foreach (string state in sc.Applies)
            {
                // Остановка времени на себя — все враги в радиусе.
                if (sc.TimeStop != null && state == sc.TimeStop.State) continue;
                h.AddState(state, now);
            }
            Vector2 a = ToArea(transform.position);
            if (sc.TimeStop != null)
            {
                int n = 0;
                foreach (Enemy e in core.Combat.Enemies.List)
                {
                    if (e.Mode == EnemyMode.Dead || Geo.Hypot(e.X - a.x, e.Z - a.y) > sc.TimeStop.Radius) continue;
                    core.Combat.Enemies.AddState(e, sc.TimeStop.State, now, sc.TimeStop.Seconds);
                    n++;
                }
                what += ": время встало у " + n + " врагов";
            }
            if (sc.Summon != null) Summon(sc, a, now);
            Log.Add(what, Palette.Good);
            if (look != null) look.Burst(sc.Visual, transform.position + Vector3.up);
        }

        void Summon(SceneCast sc, Vector2 at, double now)
        {
            core.Allies.Call(sc.Summon, at.x, at.y, now, game.AllyEvents);
            Log.Add("Призван: " + sc.Summon.Name, Palette.Good);
        }

        /// <summary>Практика мастерства (vision §11): место — поверхность, цель — вид врага или «self».</summary>
        void Practice(string chain, string place, string target)
        {
            MagicKit kit = core.Kit;
            int before = Mastery.Stats(Mage, kit.MasteryRules).Level;
            PracticeReport r = Mastery.Practice(Mage, chain, new PracticeCase { Place = place, Target = target }, kit.Book, kit.MasteryRules);
            if (r.MageLevel > before)
            {
                Pool.SetMax(kit.Pool(r.MageLevel).Max, game.Now);
                Log.Add("Уровень мага " + r.MageLevel + " — запас маны больше", Palette.Good);
            }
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

        /// <summary>Враг, которого касается точка полёта (по земле, без высоты — враги невысокие).</summary>
        Enemy Touching(Vector3 p, float radius)
        {
            Vector2 a = ToArea(p);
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
