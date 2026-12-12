// Типы магии (перенос src/spell/types.ts, docs/magic/vision.md). Только данные, без логики.
// Блок — один класс на все ступени: поля чужой ступени пустые (в TS это объединение типов).

using System.Collections.Generic;

namespace OpenFW.Spell
{
    /// <summary>Ступени блока (Stage в TS).</summary>
    public static class Stages
    {
        public const string Energy = "energy";
        public const string Object = "object";
        public const string Phenomenon = "phenomenon";
        public const string Direction = "direction";
        public const string Amplifier = "amplifier";
        public const string Modifier = "modifier";
        public const string Condition = "condition";

        public static readonly string[] All = { Energy, Object, Phenomenon, Direction, Amplifier, Modifier, Condition };
    }

    /// <summary>Порог свойства: min и/или max (нет — без ограничения).</summary>
    public sealed class Range
    {
        public double? Min;
        public double? Max;

        public bool Holds(double v) => (Min == null || v >= Min.Value) && (Max == null || v <= Max.Value);
    }

    /// <summary>Что делает явление: сдвиг свойств на ступени, движение, состояние.</summary>
    public sealed class PhenomenonEffect
    {
        public Props Props;
        public string Motion;
        public string Adds;
    }

    public sealed class Block
    {
        public string Id;
        public string Name;
        public string Stage;
        public double Cost;
        public string Text;
        /// <summary>Порядковый номер в blocks.json.</summary>
        public int Code;
        /// <summary>Высший блок (Остановить, Воскресить).</summary>
        public bool High;

        // energy
        /// <summary>pure или natural.</summary>
        public string Source;
        public string Aspect;
        // object (Kind: material, shape, state, world) и condition (Kind: timer, state…)
        public string Kind;
        public string Material;
        public string Shape;
        // phenomenon
        public string Group;
        public PhenomenonEffect Effect;
        // direction: self, forward, chosen, weapon
        public string Aim;
        // amplifier
        public string Affects;
        public string WeakName;
        // modifier
        public string Adds;
        // condition
        public double MetMul;
        public double MissMul;
        public Dictionary<string, Range> Requires;
        public double? Delay;
    }

    public sealed class ManaRules { public double Default, Min, Max; }
    public sealed class LevelRules { public double Min, Max; }
    public sealed class EnvironmentRules { public double PureBasePowerMul, PureNearPowerMul, NaturalNearCostMul, NaturalAbsentCostMul; }
    public sealed class PowerRules { public double Base, ManaExp, PerLevel, WeakFloor, AffinityMul; }
    public sealed class ScaleRules { public double PerLevel, Floor; }
    public sealed class CostRules { public double PureCreateMul, WeakenDiscountPerLevel, MaxDiscount; }
    public sealed class MasteryBonus { public double PowerBonus, CostDiscount, SpeedBonus; }
    public sealed class CastTimeRules { public double Base, PerBlock; }

    /// <summary>data/magic/rules.json.</summary>
    public sealed class MagicRules
    {
        public ManaRules Mana;
        public LevelRules Levels;
        public EnvironmentRules Environment;
        public PowerRules Power;
        public ScaleRules Scale;
        public CostRules Cost;
        public MasteryBonus Mastery;
        public CastTimeRules CastTime;
    }

    /// <summary>Штрафы стабильности (data/magic/stability.json → penalties).</summary>
    public sealed class StabilityRules
    {
        public double FreeBlocks, PerBlock, PerPositiveLevel, PerNegativeLevel, Unmastered, WeakMage, PureAbsent, PerExtraManaStep, PerWorldPhenomenon;
        public double HighMinLevel, HighPerLevelBelow;
        public double HandsBusy;
        /// <summary>Штраф за странность по её коду.</summary>
        public Dictionary<string, double> Oddities = new Dictionary<string, double>();
    }

    /// <summary>Вид сбоя (stability.json → failures).</summary>
    public sealed class FailureKind
    {
        public string Id;
        public string Name;
        public double Weight;
        /// <summary>Что должно быть в заклинании: thing, direction, created.</summary>
        public List<string> Needs = new List<string>();
        public double PowerMul;
        public double? CostMul;
        public string Text;
    }

    public sealed class PropInfo
    {
        public string Name;
        /// <summary>Слова для −2 и −1.</summary>
        public string[] Low;
        /// <summary>Слова для +1 и +2.</summary>
        public string[] High;
    }

    /// <summary>Ответ вещества на порог свойства.</summary>
    public sealed class MaterialResponse
    {
        public Dictionary<string, Range> When = new Dictionary<string, Range>();
        /// <summary>Порядок свойств в when (как в файле).</summary>
        public List<string> WhenOrder = new List<string>();
        public string Becomes;
        public string Adds;
        public string Removes;
        public string Text;
    }

    public sealed class Material
    {
        public string Id;
        public string Name;
        public Props Props;
        public List<MaterialResponse> Responses = new List<MaterialResponse>();
    }

    public sealed class Aspect
    {
        public string Name;
        public bool Natural;
        /// <summary>Явления, которые с этим аспектом сильнее (может быть null).</summary>
        public List<string> Affinity;
        public string Material;
        public Props Adds;
    }

    public sealed class Mix
    {
        public string A, B;
        public string Makes;
        public Props Adds;
    }

    /// <summary>Мир свойств и веществ (data/magic/materials.json).</summary>
    public sealed class MagicWorld
    {
        /// <summary>Свойства в порядке файла (по нему вещь описывается словами).</summary>
        public List<string> PropOrder = new List<string>();
        public Dictionary<string, PropInfo> Props = new Dictionary<string, PropInfo>();
        public Dictionary<string, Material> Materials = new Dictionary<string, Material>();
        public List<string> AspectOrder = new List<string>();
        public Dictionary<string, Aspect> Aspects = new Dictionary<string, Aspect>();
        public List<Mix> Mixes = new List<Mix>();
        /// <summary>Состояния словами: burning → «горит».</summary>
        public Dictionary<string, string> States = new Dictionary<string, string>();
        /// <summary>Свойства, которые сохраняются при превращении.</summary>
        public List<string> Carry = new List<string>();
    }

    /// <summary>Все блоки, правила и мир — то, что ядро читает из data/magic/.</summary>
    public sealed class BlockBook
    {
        public List<Block> Blocks = new List<Block>();
        public Dictionary<string, Block> ById = new Dictionary<string, Block>();
        public MagicRules Rules;
        public MagicWorld World;
        public StabilityRules Penalties;
        public List<FailureKind> Failures = new List<FailureKind>();

        public Block Get(string id) => id != null && ById.TryGetValue(id, out var b) ? b : null;
    }
}
