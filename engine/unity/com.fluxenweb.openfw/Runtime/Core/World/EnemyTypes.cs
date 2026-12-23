// Враги — данные и состояние (перенос типов src/world/enemies.ts): виды, лагеря, заклинание глазами ИИ, сам враг.
// Правила — Enemies.cs. Числа — data/combat.json.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Ближний бой врага. Windup — замах, с: в это время видно, что он сейчас ударит.</summary>
    public sealed class Attack
    {
        public double Damage, Reach, Windup, Cooldown;

        public static Attack FromJson(Json j) => new Attack { Damage = JsonGet.Num(j["damage"]), Reach = JsonGet.Num(j["reach"]), Windup = JsonGet.OptNum(j["windup"]) ?? 0, Cooldown = JsonGet.Num(j["cooldown"]) };
    }

    /// <summary>Заклинание вида: запись новой магии; WhenHurt — только когда здоровья меньше половины (лечение).</summary>
    public sealed class EnemySpellDef
    {
        public string Chain;
        public bool WhenHurt;
    }

    /// <summary>Охота на мирных существ (docs/world/creature-behavior.md): числа — combat.json → enemies[].hunt.</summary>
    public sealed class HuntDef
    {
        /// <summary>Виды существ (creatures.json), на которых охотится.</summary>
        public List<string> Prey;
        /// <summary>Ищет добычу не дальше Range от логова, бросает охоту дальше Leash от него, м.</summary>
        public double Range, Leash;
        /// <summary>Охотится раз в [EveryMin, EveryMax] с, ночью в Night раз чаще; не нашли добычу — снова через Retry с.</summary>
        public double EveryMin, EveryMax, Night, Retry;
        /// <summary>Урон за укус; бежит в Sprint раз быстрее обычного; ест у туши Feed с.</summary>
        public double Bite, Sprint, Feed;

        public static HuntDef FromJson(Json j) => new HuntDef
        {
            Prey = JsonGet.Strings(j["prey"]),
            Range = JsonGet.Num(j["range"]),
            Leash = JsonGet.Num(j["leash"]),
            EveryMin = JsonGet.Num(j["every"][0]),
            EveryMax = JsonGet.Num(j["every"][1]),
            Night = JsonGet.Num(j["night"]),
            Retry = JsonGet.Num(j["retry"]),
            Bite = JsonGet.Num(j["bite"]),
            Sprint = JsonGet.Num(j["sprint"]),
            Feed = JsonGet.Num(j["feed"]),
        };
    }

    public sealed class EnemyKind
    {
        public string Id, Name;
        public double Hp;
        public List<string> Tags;
        /// <summary>Скорость, м/с; дальность, на которой замечает; дальше Leash от дома бросает погоню.</summary>
        public double Speed, Sight, Leash;
        /// <summary>При какой доле здоровья убегает домой; 0 — не убегает.</summary>
        public double Flee;
        /// <summary>Ближний бой; null — только колдует.</summary>
        public Attack Attack;
        public List<EnemySpellDef> Spells = new List<EnemySpellDef>();
        /// <summary>Дальность каста и дистанция, на которой держится маг.</summary>
        public double Range = 20, Keep;
        /// <summary>Ходит только по местам с этими метками; null — везде.</summary>
        public List<string> Habitat;
        /// <summary>Прячется под водой, пока герой не подойдёт.</summary>
        public bool Lurk;
        /// <summary>Охота на мирных существ; null — не охотится.</summary>
        public HuntDef Hunt;
        /// <summary>Фигуры-заглушки, как в props.json.</summary>
        public List<PropPart> Parts = new List<PropPart>();

        public static EnemyKind FromJson(Json j)
        {
            var k = new EnemyKind
            {
                Id = j["id"].AsString,
                Name = j["name"].AsString,
                Hp = JsonGet.Num(j["hp"]),
                Tags = JsonGet.Strings(j["tags"]),
                Speed = JsonGet.Num(j["speed"]),
                Sight = JsonGet.Num(j["sight"]),
                Leash = JsonGet.Num(j["leash"]),
                Flee = JsonGet.OptNum(j["flee"]) ?? 0,
                Attack = j["attack"].IsObject ? Attack.FromJson(j["attack"]) : null,
                Range = JsonGet.OptNum(j["range"]) ?? 20,
                Habitat = j["habitat"].IsArray ? JsonGet.Strings(j["habitat"]) : null,
                Lurk = j["lurk"].AsBool,
                Hunt = j["hunt"].IsObject ? HuntDef.FromJson(j["hunt"]) : null,
            };
            k.Keep = JsonGet.OptNum(j["keep"]) ?? k.Range / 2;
            foreach (var s in j["spells"].Items) k.Spells.Add(new EnemySpellDef { Chain = s["chain"].AsString, WhenHurt = s["when"].AsString == "hurt" });
            foreach (var p in j["parts"].Items) k.Parts.Add(PropPart.FromJson(p));
            return k;
        }
    }

    public sealed class CampUnit
    {
        public string Kind;
        public int Count;
    }

    /// <summary>Лагерь на точке области: кто стоит, в каком радиусе, через сколько секунд и как далеко от героя оживает.</summary>
    public sealed class CampDef
    {
        public string Point;
        public double Spread, Respawn, RespawnFar;
        public List<CampUnit> Units = new List<CampUnit>();

        public static CampDef FromJson(Json j)
        {
            var c = new CampDef { Point = j["point"].AsString, Spread = JsonGet.Num(j["spread"]), Respawn = JsonGet.Num(j["respawn"]), RespawnFar = JsonGet.Num(j["respawnFar"]) };
            foreach (var u in j["units"].Items) c.Units.Add(new CampUnit { Kind = u["kind"].AsString, Count = (int)JsonGet.Num(u["count"]) });
            return c;
        }
    }

    /// <summary>Общие правила врагов (combat.json → ai).</summary>
    public sealed class AiParams
    {
        /// <summary>Дальше Wake от героя лагерь спит; Alert — радиус тревоги.</summary>
        public double Wake, Alert;
        /// <summary>Сколько секунд упирается в препятствие, прежде чем вернуться; сколько лежит побеждённый.</summary>
        public double GiveUp, Corpse;
        /// <summary>На сколько метров в сторону уйти, чтобы заклинание «Вперёд» промахнулось.</summary>
        public double SpellSpread;
        /// <summary>Поиск дороги в обход.</summary>
        public PathParams Path;

        public static AiParams FromJson(Json j) => new AiParams
        {
            Wake = JsonGet.Num(j["wake"]),
            Alert = JsonGet.Num(j["alert"]),
            GiveUp = JsonGet.Num(j["giveUp"]),
            Corpse = JsonGet.Num(j["corpse"]),
            SpellSpread = JsonGet.Num(j["spellSpread"]),
            Path = PathParams.FromJson(j["path"]),
        };
    }

    /// <summary>Enemy — автонаводка (не увернуться), Forward — по линии (можно уйти), Self — на себя.</summary>
    public enum SpellAim { Enemy, Forward, Self }

    /// <summary>Заклинание глазами ИИ врага — из MagicKit.ForEnemy (enemySpellFrom в combat.ts).</summary>
    public sealed class EnemyCast
    {
        public string Chain;
        public double Cost, CastTime, Power;
        public List<string> Tags;
        /// <summary>Состояния, которые заклинание накладывает на цель.</summary>
        public List<string> States;
        /// <summary>Толчок цели, м (пока ни одно заклинание не толкает).</summary>
        public double Push;
        public SpellAim Aim;
        /// <summary>Только поддержка (лечение) — без урона.</summary>
        public bool Support;
        /// <summary>Заклинание целиком — для картинки и чтобы подсмотреть блоки.</summary>
        public SceneCast Scene;

        public static EnemyCast From(EnemySpell e)
        {
            if (e.Error != null) throw new ArgumentException(e.Error);
            var s = e.Result;
            return new EnemyCast
            {
                Chain = s.Chain,
                Cost = s.Cost,
                CastTime = s.CastTime,
                Power = s.PowerPerTarget,
                Tags = s.Impact?.Tags ?? new List<string>(),
                States = s.Applies,
                Aim = s.TargetSide == "self" ? SpellAim.Self : s.Aim == "forward" ? SpellAim.Forward : SpellAim.Enemy,
                Support = e.Kinds.Count > 0 && e.Kinds.TrueForAll(k => k == "support"),
                Scene = s,
            };
        }
    }

    /// <summary>Hunt — бежит за добычей, Feed — ест у туши (Enemies.Hunt.cs).</summary>
    public enum EnemyMode { Idle, Chase, Windup, Return, Flee, Dead, Hunt, Feed }

    /// <summary>Что враг готовит: удар (Spell = null), укус добычи (Bite) или заклинание по линии, заданной в начале каста.</summary>
    public sealed class EnemyAction
    {
        public EnemyCast Spell;
        public bool Bite;
        public double DirX, DirZ, FromX, FromZ;
    }

    public sealed class Enemy
    {
        /// <summary>«точка:номер» — wolves:0.</summary>
        public string Id;
        public EnemyKind Kind;
        /// <summary>Номер лагеря.</summary>
        public int Camp;
        public Vec2 Spawn;
        public double X, Z;
        /// <summary>Куда смотрит: модель смотрит в −z при Yaw = 0.</summary>
        public double Yaw;
        public double Hp;
        public double MaxHp => Kind.Hp;
        public List<string> Tags => Kind.Tags;
        public readonly States States = new States();
        public readonly Status Status = new Status();
        public EnemyMode Mode = EnemyMode.Idle;
        /// <summary>Конец замаха или каста; раньше ReadyAt не атакует снова.</summary>
        public double ActAt, ReadyAt;
        public EnemyAction Action;
        public double StuckFor;
        public double DeadAt = double.NegativeInfinity;
        /// <summary>Болотник вынырнул (или враг не прячется).</summary>
        public bool Surfaced;
        public int SpellTurn;
        /// <summary>Запас маны мага; null — не колдует.</summary>
        public Caster Pool;
        /// <summary>Накопленный урон от огня и т. п. — показывается целыми числами.</summary>
        public double DotShown;
        /// <summary>Был ли подчинён на прошлом шаге.</summary>
        public bool WasTurned;
        /// <summary>На кого охотится (id существа) или null; до FeedUntil ест у туши.</summary>
        public string Prey;
        public double FeedUntil;
        /// <summary>Дорога в обход (null — идёт прямо) и та, что сейчас ищется; раньше SearchAt новую не ищет.</summary>
        public Route Path;
        public RouteSearch Search;
        public double SearchAt;
        /// <summary>Отрезок, на котором смотрим, приближается ли к цели: откуда, сколько секунд и метров должен был пройти.</summary>
        internal double LegX, LegZ, LegTime, LegWant;
        /// <summary>На прошлом отрезке почти не приблизился.</summary>
        public bool Blocked;
    }

    /// <summary>Лагерь в мире: где стоит, кто в нём и когда оживёт (бесконечность — не ждёт).</summary>
    public sealed class Camp
    {
        public CampDef Def;
        public Vec2 Pos;
        public readonly List<Enemy> Members = new List<Enemy>();
        public double RespawnAt = double.PositiveInfinity;
        /// <summary>Через сколько секунд снова охота (NaN — ещё не считали) и сколько охот уже назначено.</summary>
        public double Hunger = double.NaN;
        public int Hunts;
        /// <summary>Ищется дорога к добыче SearchPrey; Tries — сколько раз подряд её не нашлось.</summary>
        public PathSearch Search;
        public string SearchPrey;
        public int Tries;
    }

    /// <summary>Что враги знают о герое.</summary>
    public sealed class HeroView
    {
        public double X, Z;
        public bool Alive = true;
        /// <summary>Множитель дальности, на которой героя видно (в пару — меньше).</summary>
        public double Hidden = 1;
        /// <summary>Призванные существа героя: враг бьёт того, кто ближе; null — нет.</summary>
        public IReadOnlyList<Ally> Decoys;
        /// <summary>Мирные существа и туши — добыча для охоты; null — нет.</summary>
        public IReadOnlyList<PreyView> Prey;
        /// <summary>Доля ночи 0…1: ночью охотятся чаще.</summary>
        public double Night;
    }
}
