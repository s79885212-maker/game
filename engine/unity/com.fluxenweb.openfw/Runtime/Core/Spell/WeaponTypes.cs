// Оружие, приёмы и реакции по меткам — данные (перенос типов src/spell/weapon.ts; data/weapons.json, data/reactions.json).

using System;
using System.Collections.Generic;

namespace OpenFW.Spell
{
    /// <summary>Реакция двух меток (data/reactions.json): прибавка к урону и метки-состояния на цели.</summary>
    public sealed class TagReaction
    {
        public string Id, Name;
        /// <summary>Метки, которые встретились.</summary>
        public string A, B;
        public double PowerBonus;
        public string Fx;
        public List<string> Adds = new List<string>();
    }

    public sealed class Weapon
    {
        public string Id, Name;
        public double Damage;
        /// <summary>Длительность удара, с.</summary>
        public double SwingTime;
        /// <summary>Дальность удара, м.</summary>
        public double Reach;
        /// <summary>Ширина удара, градусы.</summary>
        public double Arc;
        /// <summary>Собственный эффект клинка: метки реагируют с целью.</summary>
        public List<string> Tags = new List<string>();
        public string Color;
        /// <summary>Цвет излучения клинка; null — не светится.</summary>
        public string Glow;
        /// <summary>Длина клинка (для модели), м.</summary>
        public double Length;
        /// <summary>Выносливость за удар.</summary>
        public double Stamina;
        /// <summary>Доля урона спереди, которую держит блок этим оружием.</summary>
        public double Guard;
        /// <summary>Вид оружия (weapons.json → kinds): приёмы и мастерство.</summary>
        public string Kind;
        /// <summary>Оружие само предмет мага (id из items.json) — посох; иначе null.</summary>
        public string Focus;
    }

    /// <summary>Готовый приём вида оружия (vision §20): множители к числам оружия.</summary>
    public sealed class Move
    {
        public string Id, Name;
        public double DamageMul, StaminaMul, TimeMul;
        public double? ReachMul;
        /// <summary>Ширина удара, градусы — заменяет ширину оружия.</summary>
        public double? Arc;
        /// <summary>Стрела в одну цель впереди.</summary>
        public bool Ranged;
        /// <summary>Отбросить цель на N м.</summary>
        public double? Push;
        /// <summary>Состояние цели (combat.json → states) или null.</summary>
        public string State;
        public string Text;
    }

    /// <summary>Вид оружия (vision §21): мечи, двуручные, луки, щиты.</summary>
    public sealed class WeaponKind
    {
        public string Id, Name;
        /// <summary>one_handed, two_handed, ranged, unarmed.</summary>
        public string Group;
        /// <summary>Сколько рук занимает.</summary>
        public int Hands;
        /// <summary>Как выглядит: blade, bow, shield.</summary>
        public string Model;
        public List<Move> Moves = new List<Move>();
    }

    /// <summary>Бонусы мастерства вида оружия: урон ×, выносливость ×, время ×.</summary>
    public sealed class ArmsBonus
    {
        public double Damage = 1, Stamina = 1, Time = 1;
    }

    public sealed class StrikeResult
    {
        public double Damage;
        public List<string> Tags = new List<string>();
        /// <summary>Реакции удара с целью.</summary>
        public List<TagReaction> Reactions = new List<TagReaction>();
        /// <summary>Метки-состояния, которые удар оставляет на цели.</summary>
        public List<string> Adds = new List<string>();
        /// <summary>Из чего сложился урон — для подсказки игроку.</summary>
        public List<string> Parts = new List<string>();
    }

    /// <summary>
    /// Приём конкретного оружия: числа уже посчитаны, Hit — урон по меткам цели. Зачарование и мана воина
    /// не меняют приём, а дают новый поверх старого (Enchanting.Apply, Inner.Empower).
    /// </summary>
    public sealed class MoveUse
    {
        public Move Move;
        public string Name;
        public double Damage, Stamina;
        /// <summary>Длительность удара, с.</summary>
        public double Time;
        public double Reach, Arc;
        public bool Ranged;
        public double Push;
        public string State;
        /// <summary>Сколько маны стоит удар (мана воина); обычный — 0.</summary>
        public double Mana;
        public Func<IReadOnlyCollection<string>, StrikeResult> Hit;

        public MoveUse Clone() => (MoveUse)MemberwiseClone();
    }
}
