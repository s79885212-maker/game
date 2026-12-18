// Опции и результат каста (перенос CastOptions, Part, PhenomenonPower, Failure, SpellCast из src/spell/cast.ts).

using System.Collections.Generic;

namespace OpenFW.Spell
{
    /// <summary>Предмет мага (data/magic/items.json, этап О3). Здесь — то, что нужно касту; правила рук — gear.ts.</summary>
    public sealed class MageItem
    {
        public string Id;
        public string Name;
        /// <summary>staff, wand или ring.</summary>
        public string Kind;
        public double Hands;
        public double Stability;
        public double Control;
        public double Mana;
        /// <summary>Аспект склонности или null.</summary>
        public string Aspect;
        public double AspectPower = 1;
        public string Text;
    }

    /// <summary>Что маг держит: чем заняты обе руки (null — рука свободна) и какие предметы действуют.</summary>
    public class CastGear
    {
        public string BusyHands;
        public List<MageItem> Items = new List<MageItem>();
    }

    /// <summary>Штраф «не своего» готового заклинания (learning.json → ready.penalty).</summary>
    public sealed class SpellPenalty
    {
        public double PowerMul = 1;
        public double CostMul = 1;
        public double Stability;
        public string Text;
    }

    public sealed class CastOptions
    {
        public CastEnv Env;
        /// <summary>Мастерство 0…1; null — 0 (новое заклинание).</summary>
        public double? Mastery;
        /// <summary>Контроль мага 0…1; null — 0,5.</summary>
        public double? Control;
        /// <summary>Сколько маны у мага; не хватает — заклинание не срабатывает. null — не проверять.</summary>
        public double? Available;
        /// <summary>Seed броска на сбой; null — броска нет, только шанс.</summary>
        public double? Seed;
        public SpellPenalty Penalty;
        /// <summary>Уровень мага (высшие блоки); null — 0.</summary>
        public double? Level;
        public CastGear Gear;

        public CastOptions Clone() => (CastOptions)MemberwiseClone();
    }

    /// <summary>Слагаемое расчёта — для разбивки «откуда это число».</summary>
    public sealed class Part
    {
        public string Text;
        public double Value;
    }

    /// <summary>Что делает явление: сила, размер, длительность (множители).</summary>
    public sealed class PhenomenonPower
    {
        public int At;
        public string Id;
        public string Name;
        public double Power;
        public double Size;
        public double Duration;
    }

    public sealed class Failure
    {
        public FailureKind Kind;
        public string Text;
    }

    /// <summary>Условия заклинания: множитель силы, если все сработали, и если ни одно.</summary>
    public sealed class SpellCondition
    {
        public List<Block> Blocks = new List<Block>();
        public double MetMul;
        public double MissMul;
    }

    public sealed class SpellCast
    {
        public SpellRun Run;
        public double Cost;
        public List<Part> CostParts = new List<Part>();
        public double Power;
        public List<Part> PowerParts = new List<Part>();
        public List<PhenomenonPower> Phenomena = new List<PhenomenonPower>();
        public SpellCondition Condition;
        public double Stability;
        /// <summary>Что снижает (value &gt; 0) и повышает стабильность.</summary>
        public List<Part> StabilityParts = new List<Part>();
        /// <summary>Время каста, с.</summary>
        public double CastTime;
        public double FailChance;
        /// <summary>Не хватило маны — ничего не произошло.</summary>
        public bool Fizzled;
        /// <summary>Сбой, если был бросок и он не удался.</summary>
        public Failure Failure;
    }

    /// <summary>Цель в момент срабатывания условия: её свойства и осталась ли на месте.</summary>
    public sealed class ConditionTarget
    {
        public Props Props;
        public bool? StillThere;
    }
}
