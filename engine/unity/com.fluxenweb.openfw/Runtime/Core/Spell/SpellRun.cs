// Выполнение рецепта: окружение, вещи, события (перенос CastEnv, EnergyUse, Thing, SpellEvent, SpellRun из types.ts).

using System.Collections.Generic;

namespace OpenFW.Spell
{
    /// <summary>Окружение мага в момент каста: какие аспекты рядом и каких нет совсем (null — не задано).</summary>
    public sealed class CastEnv
    {
        public List<string> Near;
        public List<string> Absent;

        public bool IsNear(string aspect) => Near != null && Near.Contains(aspect);
        public bool IsAbsent(string aspect) => Absent != null && Absent.Contains(aspect);
    }

    /// <summary>Как окружение изменило энергию (vision §3).</summary>
    public sealed class EnergyUse
    {
        public Block Block;
        public double Mana;
        /// <summary>Множитель цены: природная рядом с аспектом дешевле, без него — дороже.</summary>
        public double CostMul = 1;
        /// <summary>Множитель силы: чистая сильнее, рядом с аспектом — ещё сильнее.</summary>
        public double PowerMul = 1;
    }

    /// <summary>То, что заклинание создало, взяло из мира или сделало из самой энергии.</summary>
    public sealed class Thing
    {
        /// <summary>t1, t2… в порядке появления.</summary>
        public string Id;
        /// <summary>energy, created или world.</summary>
        public string Origin;
        /// <summary>Вещество; у взятого из мира — null.</summary>
        public string Material;
        public string Shape;
        public Props Props = new Props();
        public List<string> States = new List<string>();
        /// <summary>thrown, pulled, held… или null.</summary>
        public string Motion;
        /// <summary>self, forward, chosen, weapon или null.</summary>
        public string Aim;
        /// <summary>Сдвиги свойств для предмета мира (origin world).</summary>
        public Props Pending = new Props();
    }

    /// <summary>Что произошло на шаге.</summary>
    public sealed class SpellEvent
    {
        /// <summary>Номер шага в ParsedSpell.Steps.</summary>
        public int Step;
        /// <summary>Место блока в цепочке.</summary>
        public int At;
        public List<string> Things = new List<string>();
        /// <summary>Летело ли это в момент события.</summary>
        public bool InFlight;
        public string Text;
    }

    public sealed class SpellRun
    {
        public ParsedSpell Spell;
        public List<EnergyUse> Energy = new List<EnergyUse>();
        public List<Thing> Things = new List<Thing>();
        public List<SpellEvent> Events = new List<SpellEvent>();
        /// <summary>Странности разбора + выполнения.</summary>
        public List<Oddity> Oddities = new List<Oddity>();
    }
}
