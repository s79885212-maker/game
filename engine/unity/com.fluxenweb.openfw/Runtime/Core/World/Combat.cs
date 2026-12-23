// Бой в долине (перенос createCombat из src/world/combat.ts): герой + враги + магия мира. Игра зовёт Update каждый кадр и
// показывает события.
//
// Здесь сходится то, что касается обоих: враг ударил или заколдовал героя — урон с учётом реакций заклинания с метками
// героя и его брони, защита, состояния; место горит — жжёт всех; герой погиб — враги успокаиваются.
// Заклинания героя по врагам считает игра — SpellEffects.HitTarget и Enemies.AddState.

using System;
using System.Collections.Generic;
using OpenFW.Core;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Чем бой пользуется: магия на земле, заклинания врагов, реакции, защита героя.</summary>
    public sealed class CombatTools
    {
        /// <summary>Метки места (болотник ходит по мокрому) и урон от него (огонь жжёт).</summary>
        public GroundMagic Ground;
        /// <summary>Запись → заклинание врага (MagicKit.ForEnemy).</summary>
        public Func<string, EnemySpell> Spell;
        /// <summary>Запас маны врага-мага (MagicKit.Pool).</summary>
        public PoolRules Pool;
        public ReactFn React;
        /// <summary>Рывок, блок, парирование, броня; null — удары проходят как есть.</summary>
        public Defense Defense;
        /// <summary>Чем сейчас держат блок (оружие в руке); null — нечем.</summary>
        public Func<Weapon> Guard;
        /// <summary>Мирные существа — добыча волков; null — волки не охотятся.</summary>
        public IWild Wild;

        public static CombatTools From(MagicKit kit, GroundMagic ground, Defense defense = null, Func<Weapon> guard = null) =>
            new CombatTools { Ground = ground, Spell = kit.ForEnemy, Pool = kit.Pool(), React = kit.React, Defense = defense, Guard = guard };
    }

    public sealed class Combat
    {
        private readonly CombatTools _tools;
        private readonly HeroView _view = new HeroView();
        private readonly List<CombatEvent> _stepEvents = new List<CombatEvent>();
        /// <summary>Куда смотрит герой (для блока спереди).</summary>
        private double _faceX, _faceZ = -1;

        public CombatData Data { get; }
        public Hero Hero { get; }
        public Enemies Enemies { get; }
        /// <summary>Мирные существа: в игре они появляются позже боя (CreatureLife.Start), поэтому ставятся отдельно.</summary>
        public IWild Wild
        {
            get => _tools.Wild;
            set => _tools.Wild = value;
        }

        public Combat(Area area, CombatData data, Walker walker, CombatTools tools)
        {
            Data = data;
            _tools = tools;
            Enemies = new Enemies(area, data, walker, tools);
            Hero = new Hero(area, data.Hero, data.States);
        }

        /// <summary>
        /// Шаг боя: (x, z) — где сейчас герой, (faceX, faceZ) — куда смотрит, decoys — его существа. События — в events по порядку.
        /// dt дробится на шаги не длиннее 0,1 с, чтобы враги не перепрыгивали препятствия.
        /// </summary>
        public void Update(double now, double dt, double x, double z, double faceX, double faceZ, IReadOnlyList<Ally> decoys, List<CombatEvent> events)
        {
            _faceX = faceX;
            _faceZ = faceZ;
            _view.Decoys = decoys;
            int steps = (int)Math.Max(1, Math.Ceiling(dt / 0.1));
            double h = dt / steps;
            for (int i = 0; i < steps; i++)
            {
                double t = now - dt + h * (i + 1);
                bool wasAlive = Hero.Alive;
                Hero.Update(t, h, x, z, _tools.Ground.HarmAt(x, z), events);
                _view.X = x;
                _view.Z = z;
                _view.Alive = Hero.Alive;
                _view.Hidden = Hero.Status.Hidden;
                _view.Prey = _tools.Wild?.Prey(t);
                _view.Night = _tools.Wild?.Night ?? 0;
                _stepEvents.Clear();
                Enemies.Update(t, h, _view, _stepEvents);
                foreach (var e in _stepEvents)
                {
                    events.Add(e);
                    if (e.Type == CombatEventType.Bite && e.Hit) _tools.Wild?.Bite(e.Prey, e.Amount, e.Enemy.X, e.Enemy.Z, t);
                    bool strikes = e.Type == CombatEventType.Attack || (e.Type == CombatEventType.Cast && e.Spell.Aim != SpellAim.Self);
                    if (!strikes || !e.Hit) continue;
                    // Враг ударил врага (подчинённый — своих или свои — подчинённого): урон и состояния сразу здесь.
                    if (e.Victim != null) HitEnemy(e, t);
                    // Удар по существу-приманке (e.Decoy) показывает и считает вызывающий — у него союзники.
                    else if (e.Decoy == null) events.Add(HitHero(e, t));
                }
                // Герой погиб (от огня под ногами или от удара) — враги успокаиваются и идут домой.
                if (wasAlive && !Hero.Alive) Enemies.CalmDown();
            }
        }

        private static List<string> Joined(IEnumerable<string> a, IEnumerable<string> b)
        {
            var out_ = new List<string>(a);
            out_.AddRange(b);
            return out_;
        }

        private CombatEvent HitHero(CombatEvent e, double now)
        {
            var from = e.Enemy;
            var hit = new HeroHit { From = from.Kind.Name, FromX = from.X, FromZ = from.Z, Defense = DefenseOutcome.Hit };
            // Что добавила броня: реакции заклинания с её метками — для подсказки.
            var armorParts = new List<string>();
            double amount = e.Type == CombatEventType.Attack ? e.Amount : SpellOnHero(e.Spell, hit, armorParts);

            var d = _tools.Defense;
            if (d != null && !(e.Spell?.Support ?? false))
            {
                bool melee = e.Type == CombatEventType.Attack;
                var r = d.ResolveHit(
                    new IncomingHit { Amount = amount, Physical = melee || d.IsPhysical(e.Spell.Tags), Melee = melee, FromX = from.X, FromZ = from.Z },
                    _view.X, _view.Z, _faceX, _faceZ, _tools.Guard?.Invoke(), now);
                amount = r.Amount;
                hit.Defense = r.Outcome;
                hit.Stamina = r.Stamina;
                if (r.Outcome == DefenseOutcome.Dodged)
                {
                    // Увернулся — ни урона, ни состояний, ни толчка.
                    Nullify(hit);
                    hit.Parts = r.Parts;
                }
                else hit.Parts = Joined(armorParts, r.Parts);
                if (r.HeroState != null) hit.States.Add(r.HeroState);
                if (r.AttackerState != null) Enemies.AddState(from, r.AttackerState, now);
            }
            else hit.Parts = armorParts;
            hit.Amount = Hero.Hurt(amount, now);
            foreach (var s in hit.States) Hero.AddState(s, now);
            return new CombatEvent { Type = CombatEventType.HeroHit, HeroHit = hit };
        }

        private static void Nullify(HeroHit hit)
        {
            hit.States.Clear();
            hit.Reactions.Clear();
            hit.Push = 0;
        }

        /// <summary>Заклинание реагирует с метками героя, его состояниями и бронёй — как заклинание героя с манекеном.</summary>
        private double SpellOnHero(EnemyCast spell, HeroHit hit, List<string> armorParts)
        {
            var body = Joined(Hero.Tags, Hero.States.Tags);
            var armorTags = _tools.Defense?.ArmorTags() ?? new List<string>();
            var found = _tools.React(spell.Tags, Joined(body, armorTags));
            if (armorTags.Count > 0)
            {
                var own = _tools.React(spell.Tags, body);
                foreach (var r in found) if (!own.Exists(o => o.Id == r.Id)) armorParts.Add($"{_tools.Defense.Armor.Name}: {r.Name} +{Js.NumberToString(r.PowerBonus)}");
            }
            hit.States.AddRange(spell.States);
            foreach (var r in found)
            {
                hit.Reactions.Add(r.Name);
                hit.States.AddRange(r.Adds);
            }
            hit.Push = spell.Push;
            double amount = spell.Support ? 0 : spell.Power + Bonus(found);
            // Антимагия: чужое заклинание слабее или совсем не берёт — ни урона, ни состояний.
            if (Hero.Status.Spells <= 0)
            {
                Nullify(hit);
                armorParts.Clear();
            }
            return amount * Hero.Status.Spells;
        }

        private static double Bonus(List<TagReaction> found)
        {
            double sum = 0;
            foreach (var r in found) sum += r.PowerBonus;
            return sum;
        }

        /// <summary>Враг попал во врага: урон (с учётом щита цели), состояния заклинания, цель просыпается.</summary>
        private void HitEnemy(CombatEvent e, double now)
        {
            var v = e.Victim;
            if (v.Mode == EnemyMode.Dead) return;
            double amount = e.Amount;
            if (e.Type == CombatEventType.Cast)
            {
                var found = _tools.React(e.Spell.Tags, Joined(v.Tags, v.States.Tags));
                double takes = v.Status.Spells;
                amount = ((e.Spell.Support ? 0 : e.Spell.Power) + Bonus(found)) * takes;
                if (takes > 0)
                {
                    foreach (var s in e.Spell.States) Enemies.AddState(v, s, now);
                    foreach (var r in found) foreach (var s in r.Adds) Enemies.AddState(v, s, now);
                }
            }
            v.Hp -= amount * v.Status.Damage;
            if (!v.Status.Turned) Enemies.Provoke(v);
        }

        /// <summary>Возродить героя (после экрана смерти). Возвращает точку области, куда его поставить.</summary>
        public AreaPoint Respawn()
        {
            _tools.Defense?.Reset();
            return Hero.Respawn();
        }

        /// <summary>Сброс сцены: герой здоров, враги дома.</summary>
        public void Reset()
        {
            _tools.Defense?.Reset();
            Hero.Reset();
            Enemies.Reset();
        }
    }
}
