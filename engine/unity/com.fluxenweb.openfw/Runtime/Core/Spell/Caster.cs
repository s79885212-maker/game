// Маг в бою: запас маны (перенос src/spell/caster.ts).
//
// Заклинание тратит из запаса свою цену. Запас растёт сам, но через RegenDelay секунд после последнего каста:
// серия дорогих заклинаний быстро опустошает запас, пауза его наполняет. Размер — от уровня мага.
// Время передаётся снаружи (now, в секундах) — в Unity это Time.time. Запас считается «лениво», без тика каждый кадр.

using System;
using System.Collections.Generic;
using static OpenFW.Spell.Calc;

namespace OpenFW.Spell
{
    public sealed class PoolRules
    {
        /// <summary>Размер запаса.</summary>
        public double Max;
        /// <summary>Сколько маны в секунду возвращается.</summary>
        public double Regen;
        /// <summary>Пауза после каста, пока запас не растёт, с.</summary>
        public double RegenDelay;
    }

    /// <summary>Можно ли кастовать сейчас. Нельзя — Why объясняет почему, Wait — сколько секунд ждать.</summary>
    public struct CastCheck
    {
        public bool Ok;
        public string Why;
        /// <summary>Бесконечность — столько маны в запас не помещается.</summary>
        public double Wait;
    }

    /// <summary>Форма на перезарядке: сколько осталось и сколько всего.</summary>
    public struct Cooldown
    {
        public string Form;
        public double Left, Total;
    }

    public sealed class Caster
    {
        private readonly PoolRules _pool;
        private double _stored;
        private double _lastCast = double.NegativeInfinity;
        /// <summary>Форма → момент, когда перезарядка закончится, и её длина.</summary>
        private readonly Dictionary<string, (double at, double total)> _ready = new Dictionary<string, (double, double)>();

        public Caster(PoolRules pool)
        {
            _pool = pool;
            Max = _stored = pool.Max;
        }

        public double Max { get; private set; }

        public double Energy(double now)
        {
            double growing = Math.Max(0, now - _lastCast - _pool.RegenDelay);
            return Math.Min(Max, _stored + growing * _pool.Regen);
        }

        /// <summary>Сколько секунд осталось до конца перезарядки формы (0 — готова).</summary>
        public double CooldownLeft(string form, double now) => Math.Max(0, (_ready.TryGetValue(form, out var r) ? r.at : 0) - now);

        public List<Cooldown> Cooldowns(double now)
        {
            var out_ = new List<Cooldown>();
            foreach (var kv in _ready) if (kv.Value.at > now) out_.Add(new Cooldown { Form = kv.Key, Left = kv.Value.at - now, Total = kv.Value.total });
            return out_;
        }

        private static string Num(double x) => Comma(R1(x));

        /// <summary>Хватает ли маны на cost и готова ли форма (null — без формы).</summary>
        public CastCheck Check(double cost, double now, string form = null)
        {
            double cd = string.IsNullOrEmpty(form) ? 0 : CooldownLeft(form, now);
            if (cd > 0) return new CastCheck { Why = $"Форма ещё перезаряжается: {Num(cd)} с", Wait = cd };
            double have = Energy(now);
            if (have >= cost) return new CastCheck { Ok = true, Why = "" };
            if (cost > Max) return new CastCheck { Why = $"Заклинание стоит {Num(cost)}, а весь запас — {Num(Max)}", Wait = double.PositiveInfinity };
            // Ждать: остаток паузы перед ростом + сколько расти до цены.
            double delay = Math.Max(0, _lastCast + _pool.RegenDelay - now);
            double wait = delay + (cost - have) / _pool.Regen;
            return new CastCheck { Why = $"Не хватает маны: {Num(have)} из {Num(cost)} — ещё {Num(wait)} с", Wait = wait };
        }

        /// <summary>Потратить ману и запустить перезарядку формы. Проверку (Check) делает вызывающий.</summary>
        public void Spend(double cost, double now, string form = null, double cooldown = 0)
        {
            _stored = Math.Max(0, Energy(now) - cost);
            _lastCast = now;
            if (!string.IsNullOrEmpty(form) && cooldown > 0) _ready[form] = (now + cooldown, cooldown);
        }

        /// <summary>Новый размер запаса (маг вырос): запас меняется на ту же величину.</summary>
        public void SetMax(double max, double now)
        {
            if (max == Max) return;
            _stored = Math.Max(0, Energy(now) + (max - Max));
            _lastCast = Math.Min(_lastCast, now - _pool.RegenDelay); // запас продолжает расти, как рос
            Max = max;
        }

        /// <summary>Полный запас, перезарядки сброшены (возрождение).</summary>
        public void Reset()
        {
            _stored = Max;
            _lastCast = double.NegativeInfinity;
            _ready.Clear();
        }
    }
}
