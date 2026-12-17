// Выносливость и защита героя (перенос createDefense из src/world/defense.ts): рывок, блок, парирование, броня.
//
// Выносливость тратится на удары, рывок и блок и растёт сама через StaminaRegenDelay с после траты — лениво, по времени,
// без тика каждый кадр. Пока герой держит блок, она не растёт. Удар проходит через ResolveHit: рывок → парирование →
// блок спереди → броня. Время и положение передаются снаружи. Числа — data/warrior.json и weapons.json (stamina, guard).

using System;
using System.Collections.Generic;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Удар по герою.</summary>
    public struct IncomingHit
    {
        public double Amount;
        /// <summary>Удар оружием или заклинание с физическими метками — его держат блок и броня.</summary>
        public bool Physical;
        /// <summary>Ближний бой — его можно парировать.</summary>
        public bool Melee;
        /// <summary>Откуда пришёл — блок держит только спереди.</summary>
        public double FromX, FromZ;
    }

    public enum DefenseOutcome { Hit, Dodged, Blocked, Parried, Broken }

    public sealed class HitResult
    {
        /// <summary>Сколько урона дошло до героя (до щита-состояния и смерти).</summary>
        public double Amount;
        public DefenseOutcome Outcome;
        /// <summary>Сколько выносливости ушло на блок или парирование.</summary>
        public double Stamina;
        /// <summary>Состояние герою (защиту пробили) и нападающему (парировали); null — нет.</summary>
        public string HeroState, AttackerState;
        /// <summary>Что снизило урон — для подсказки игроку.</summary>
        public List<string> Parts = new List<string>();
    }

    /// <summary>Получилось ли; нет — Why объясняет почему.</summary>
    public struct Attempt
    {
        public bool Ok;
        public string Why;
    }

    public sealed class Defense
    {
        private static readonly BodyBoost NoBoost = new BodyBoost();

        private readonly WarriorParams _w;
        private readonly Func<Props, List<string>> _tagsOf;
        /// <summary>Метки брони считаются один раз на броню, а не на каждый удар.</summary>
        private readonly Dictionary<string, List<string>> _tagCache = new Dictionary<string, List<string>>();
        private static readonly List<string> NoTags = new List<string>();

        private double _stored;
        private double _lastSpend = double.NegativeInfinity;
        private double _dodgeAt = double.NegativeInfinity;
        /// <summary>Когда поднят блок; null — не держит.</summary>
        private double? _blockSince;

        /// <summary>tagsOf — метки по свойствам (MagicKit.PropTags): с ним броня реагирует на магию; null — у брони нет меток.</summary>
        public Defense(WarriorParams w, Func<Props, List<string>> tagsOf = null)
        {
            _w = w;
            _tagsOf = tagsOf;
            Armor = w.FindArmor(w.ArmorDefault);
            Max = _stored = w.StaminaMax;
            Boost = NoBoost;
        }

        public double Max { get; private set; }
        public ArmorDef Armor { get; private set; }
        /// <summary>Чем мана воина усиливает тело сейчас.</summary>
        public BodyBoost Boost { get; private set; }
        public bool Blocking => _blockSince.HasValue;

        private static string Num(double x) => Calc.Comma(Calc.R1(x));

        /// <summary>Выносливость сейчас. Пока держит блок — не растёт.</summary>
        public double Stamina(double now)
        {
            double from = _blockSince.HasValue ? now : _lastSpend + _w.StaminaRegenDelay;
            double growing = Math.Max(0, now - from);
            return Math.Min(Max, _stored + growing * _w.StaminaRegen * Armor.StaminaRegen * Boost.StaminaRegen);
        }

        /// <summary>Скорость роста меняется (броня, усиление, запас): запомнить, сколько есть, и расти дальше от сейчас.</summary>
        private void Rebase(double now)
        {
            double growingFrom = _lastSpend + _w.StaminaRegenDelay;
            _stored = Stamina(now);
            if (!_blockSince.HasValue && now > growingFrom) _lastSpend = now - _w.StaminaRegenDelay;
        }

        private void Take(double cost, double now)
        {
            _stored = Math.Max(0, Stamina(now) - cost);
            _lastSpend = now;
        }

        /// <summary>Метки брони по её свойствам: реагируют с заклинаниями врагов вместе с метками героя.</summary>
        public List<string> ArmorTags()
        {
            if (_tagsOf == null || Armor.Props == null) return NoTags;
            if (!_tagCache.TryGetValue(Armor.Id, out var t)) _tagCache[Armor.Id] = t = _tagsOf(Armor.Props);
            return t;
        }

        /// <summary>Усиление воина помогает телу (null — выключено).</summary>
        public void SetBoost(BodyBoost next, double now)
        {
            var b = next ?? NoBoost;
            if (b == Boost) return;
            Rebase(now);
            Boost = b;
        }

        /// <summary>Новый запас выносливости (тело выросло): выносливость растёт на ту же величину.</summary>
        public void SetMax(double next, double now)
        {
            if (next == Max) return;
            Rebase(now);
            _stored = Math.Max(0, Math.Min(next, _stored + (next - Max)));
            Max = next;
        }

        /// <summary>Сменить броню (id из warrior.json); нет такой — остаётся прежняя.</summary>
        public ArmorDef SetArmor(string id, double now = 0)
        {
            Rebase(now);
            return Armor = _w.FindArmor(id) ?? Armor;
        }

        /// <summary>Физическое ли (метки из physicalTags): такое держат блок и броня.</summary>
        public bool IsPhysical(IEnumerable<string> tags) => _w.IsPhysical(tags);

        /// <summary>Множитель скорости: броня, поднятый блок и усиление воина.</summary>
        public double MoveMul() => Armor.Move * (_blockSince.HasValue ? _w.BlockMove : 1) * Boost.Move;

        /// <summary>Потратить выносливость (удар оружием). Не хватает — нельзя.</summary>
        public Attempt Spend(double cost, double now, string what = "удар")
        {
            double have = Stamina(now);
            if (have < cost) return new Attempt { Why = $"Нет сил на {what}: выносливость {Num(have)} из {Num(cost)}" };
            Take(cost, now);
            return new Attempt { Ok = true, Why = "" };
        }

        /// <summary>Рывок: тратит выносливость и даёт неуязвимость.</summary>
        public Attempt Dodge(double now)
        {
            if (now - _dodgeAt < _w.DodgeCooldown) return new Attempt { Why = "Рывок ещё не готов" };
            var r = Spend(_w.DodgeCost, now, "рывок");
            if (r.Ok) _dodgeAt = now;
            return r;
        }

        public bool Invulnerable(double now) => now - _dodgeAt < _w.DodgeInvuln;

        /// <summary>Поднять блок (держать клавишу).</summary>
        public void BlockUp(double now)
        {
            if (_blockSince.HasValue) return;
            _stored = Stamina(now);
            _blockSince = now;
        }

        /// <summary>Опустить блок: выносливость начинает расти после паузы.</summary>
        public void BlockDown(double now)
        {
            if (!_blockSince.HasValue) return;
            _stored = Stamina(now);
            _lastSpend = now;
            _blockSince = null;
        }

        /// <summary>Удар по герою в (x, z) лицом по (faceX, faceZ). guard — оружие, которым держит блок (null — нечем).</summary>
        public HitResult ResolveHit(IncomingHit hit, double x, double z, double faceX, double faceZ, Weapon guard, double now)
        {
            var r = new HitResult { Outcome = DefenseOutcome.Hit };
            if (Invulnerable(now))
            {
                r.Outcome = DefenseOutcome.Dodged;
                r.Parts.Add("рывок");
                return r;
            }
            r.Amount = hit.Amount;
            if (_blockSince.HasValue && guard != null && hit.Physical && InFront(hit, x, z, faceX, faceZ))
            {
                if (hit.Melee && now - _blockSince.Value <= _w.ParryWindow && Stamina(now) >= _w.ParryCost)
                {
                    Take(_w.ParryCost, now);
                    r.Amount = 0;
                    r.Outcome = DefenseOutcome.Parried;
                    r.Stamina = _w.ParryCost;
                    r.AttackerState = _w.ParryStun;
                    r.Parts.Add("парирование");
                    return r;
                }
                // Блок держит долю guard, каждая удержанная единица стоит BlockPerDamage выносливости.
                double want = r.Amount * guard.Guard;
                double have = Stamina(now);
                double held = Math.Min(want, have / _w.BlockPerDamage);
                r.Stamina = held * _w.BlockPerDamage;
                _stored = have - r.Stamina;
                r.Amount -= held;
                r.Parts.Add($"блок ({guard.Name}) −{Num(held)}");
                WearArmor(r);
                r.Outcome = DefenseOutcome.Blocked;
                if (held < want - 1e-9)
                {
                    r.Outcome = DefenseOutcome.Broken;
                    r.HeroState = _w.BlockBroken;
                    r.Parts.Add("защита пробита");
                }
                return r;
            }
            if (hit.Physical) WearArmor(r);
            return r;
        }

        /// <summary>Спереди ли удар: угол между взглядом и направлением на нападающего.</summary>
        private bool InFront(IncomingHit hit, double x, double z, double faceX, double faceZ)
        {
            double dx = hit.FromX - x, dz = hit.FromZ - z;
            double d = Geo.Hypot(dx, dz), f = Geo.Hypot(faceX, faceZ);
            double cos = (dx * faceX + dz * faceZ) / ((d == 0 ? 1 : d) * (f == 0 ? 1 : f));
            return cos >= Math.Cos(((_w.BlockArc / 2) * Math.PI) / 180);
        }

        /// <summary>Броня и усиление воина снижают физический урон.</summary>
        private void WearArmor(HitResult r)
        {
            if (r.Amount <= 0) return;
            if (Armor.Physical < 1)
            {
                r.Parts.Add($"{Armor.Name} ×{Num(Armor.Physical)}");
                r.Amount *= Armor.Physical;
            }
            if (Boost.Physical < 1)
            {
                r.Parts.Add($"усиление воина ×{Num(Boost.Physical)}");
                r.Amount *= Boost.Physical;
            }
        }

        /// <summary>Полный запас, блок опущен (возрождение, сброс сцены).</summary>
        public void Reset()
        {
            _stored = Max;
            _lastSpend = _dodgeAt = double.NegativeInfinity;
            _blockSince = null;
        }
    }
}
