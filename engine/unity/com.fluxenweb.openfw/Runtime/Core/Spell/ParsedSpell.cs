// Разобранное заклинание (перенос Placed, Step, Oddity, ParsedSpell из src/spell/types.ts).

using System.Collections.Generic;

namespace OpenFW.Spell
{
    /// <summary>Блок в цепочке: какой, где и с каким числом (мана у энергии, уровень у усилителя).</summary>
    public sealed class Placed
    {
        public Block Block;
        /// <summary>Место в цепочке, с 0.</summary>
        public int Index;
        /// <summary>Мана у энергии, уровень у усилителя; у остальных — null.</summary>
        public double? Amount;
    }

    public enum StepKind { Energy, Object, Phenomenon, Direction }

    /// <summary>
    /// Шаг рецепта: energy — откуда сила; object — создать/взять (блоки подряд — один шаг);
    /// phenomenon — что сделать с тем, что перед ним (с усилителями); direction — куда отправить.
    /// </summary>
    public sealed class Step
    {
        public StepKind Kind;
        public Placed Energy;
        public List<Placed> Objects;
        public List<Placed> Modifiers;
        public Placed Phenomenon;
        public List<Placed> Amplifiers;
        public Placed Direction;

        /// <summary>energy, object, phenomenon, direction — как в TS.</summary>
        public string KindName => Kind switch
        {
            StepKind.Energy => "energy",
            StepKind.Object => "object",
            StepKind.Phenomenon => "phenomenon",
            _ => "direction",
        };
    }

    /// <summary>Коды странностей сборки (OddityCode в TS).</summary>
    public static class OddityCodes
    {
        public const string UnknownBlock = "unknown_block";
        public const string NoEnergy = "no_energy";
        public const string EnergyNotFirst = "energy_not_first";
        public const string AmountNotAllowed = "amount_not_allowed";
        public const string BadAmount = "bad_amount";
        public const string AmplifierWithoutPhenomenon = "amplifier_without_phenomenon";
        public const string ModifierWithoutObject = "modifier_without_object";
        public const string NothingToActOn = "nothing_to_act_on";
        public const string NoDirection = "no_direction";
        public const string Empty = "empty";
        public const string Unmixable = "unmixable";
        public const string NoEffect = "no_effect";
    }

    /// <summary>Странность: не ошибка — заклинание собирается, но нестабильнее или что-то не делает.</summary>
    public sealed class Oddity
    {
        public string Code;
        /// <summary>Места виноватых блоков в цепочке.</summary>
        public List<int> At = new List<int>();
        public string Text;
        /// <summary>Как исправить (может не быть).</summary>
        public string Fix;
    }

    public sealed class ParsedSpell
    {
        /// <summary>Цепочка как написал игрок.</summary>
        public string Text;
        /// <summary>Цепочка в одном виде (FLAME:10-ORB-THROW-FORWARD) — ключ мастерства.</summary>
        public string Canonical;
        public List<Placed> Placed = new List<Placed>();
        public List<Step> Steps = new List<Step>();
        public List<Placed> Conditions = new List<Placed>();
        /// <summary>Сколько маны вложено: сумма по энергиям.</summary>
        public double Mana;
        public List<Oddity> Oddities = new List<Oddity>();
    }

    /// <summary>Блок как записан: id в верхнем регистре и число после двоеточия.</summary>
    public sealed class Token
    {
        public string Id;
        public double? Amount;
        public string Raw;
    }
}
