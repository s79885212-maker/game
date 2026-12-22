// Что произошло за шаг боя (EnemyEvent, HeroEvent, HeroHit из src/world/): игра показывает, бой считает урон.

using System.Collections.Generic;

namespace OpenFW.World
{
    public enum CombatEventType
    {
        /// <summary>Враг заметил героя.</summary>
        Notice,
        /// <summary>Замах или каст начался (Enemy.Action).</summary>
        Windup,
        /// <summary>Удар: Hit, Amount — урон, Decoy или Victim — если бил не героя.</summary>
        Attack,
        /// <summary>Заклинание сработало: Spell, Hit, ToX/ToZ — куда прилетело.</summary>
        Cast,
        /// <summary>Подчинён (On) или очнулся.</summary>
        Turned,
        /// <summary>Замах сорвали.</summary>
        Interrupt,
        /// <summary>Урон со временем (Amount); Enemy = null — по герою.</summary>
        Dot,
        /// <summary>Повержен; Enemy = null — герой.</summary>
        Die,
        /// <summary>Лагерь Camp ожил.</summary>
        Respawn,
        /// <summary>Герой дошёл до значимой точки Point — здесь он возродится.</summary>
        Discover,
        /// <summary>Герой получил удар: HeroHit.</summary>
        HeroHit,
        /// <summary>Лагерь Camp вышел на охоту за существом Prey.</summary>
        Hunt,
        /// <summary>Укус добычи Prey: Hit, Amount — урон.</summary>
        Bite,
        /// <summary>Добыча Prey пала — враг ест.</summary>
        Feed,
    }

    public sealed class CombatEvent
    {
        public CombatEventType Type;
        /// <summary>С каким врагом; null — с самим героем.</summary>
        public Enemy Enemy;
        public bool Hit, On;
        public double Amount;
        public EnemyCast Spell;
        public double ToX, ToZ;
        /// <summary>id существа-приманки, которое ударили вместо героя; null — нет.</summary>
        public string Decoy;
        /// <summary>Враг, которого ударил враг (подчинённый — своих или свои — подчинённого); null — нет.</summary>
        public Enemy Victim;
        public int Camp;
        /// <summary>id мирного существа — для Hunt, Bite, Feed.</summary>
        public string Prey;
        public AreaPoint Point;
        public HeroHit HeroHit;
    }

    /// <summary>Герой получил удар — для картинки и журнала.</summary>
    public sealed class HeroHit
    {
        /// <summary>Сколько здоровья снято.</summary>
        public double Amount;
        /// <summary>Имя нападающего.</summary>
        public string From;
        public List<string> Reactions = new List<string>();
        public List<string> States = new List<string>();
        /// <summary>Толчок: на сколько метров и откуда.</summary>
        public double Push, FromX, FromZ;
        /// <summary>Что сделала защита и сколько выносливости это стоило.</summary>
        public DefenseOutcome Defense;
        public double Stamina;
        /// <summary>Что снизило урон — для подсказки.</summary>
        public List<string> Parts = new List<string>();
    }
}
