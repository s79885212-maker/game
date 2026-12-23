// Какой клип играет призванное существо и на какой секунде (без движка). Поведение считает Allies, здесь — только поза:
//   появление → стоит или идёт → замах → удар → … → исчезание.
// Удар клипа совпадает с ударом ядра: клип strike начинается за hitAt до момента ActAt, а замах сжимается под оставшееся время.
// Шаг клипа идёт со скоростью существа, чтобы ноги не скользили. Проверка — SummonLookTests.

using System;

namespace OpenFW.World
{
    public sealed class SummonPose
    {
        // Порядок — SummonLook.Clips.
        public const int Idle = 0, Walk = 1, Windup = 2, Strike = 3, Vanish = 4, Spawn = 5, Count = 6;
        /// <summary>Медленнее этого, м/с, существо стоит, а не идёт.</summary>
        private const double Still = 0.15;

        private readonly double[] _length;
        private readonly double _stride, _maxWalk, _hitAt, _blend, _appear, _vanish;
        private readonly double[] _steps;
        private double _strikeAt = double.NaN, _goneAt = double.NaN;
        private double _windupFrom;
        private bool _struck, _first = true;

        /// <summary>Вес и время каждого клипа, с.</summary>
        public double[] Weight { get; } = new double[Count];
        public double[] Time { get; } = new double[Count];
        /// <summary>Какой клип сейчас главный.</summary>
        public int Clip { get; private set; } = Spawn;
        /// <summary>Насколько проявилось, 0..1 (Shaders/SummonMath.hlsl → SmAppear).</summary>
        public double Appear { get; private set; }
        /// <summary>Замахивается или бьёт, 0..1 — плавно, вместе с переходом клипов: руны разгораются.</summary>
        public double Fury => Weight[Windup] + Weight[Strike];
        /// <summary>За этот шаг: нога коснулась земли, пришёлся удар.</summary>
        public bool Stepped { get; private set; }
        public bool Struck { get; private set; }
        /// <summary>Исчезло совсем — вид можно убрать.</summary>
        public bool Done { get; private set; }

        /// <summary>lengths — длины клипов модели в порядке SummonLook.Clips; у простой фигуры model = null.</summary>
        public SummonPose(double[] lengths, SummonModelLook model, SummonLook look)
        {
            _length = lengths;
            _stride = model?.Stride ?? 0;
            _maxWalk = model?.MaxWalk ?? 1;
            _hitAt = Math.Min(model?.HitAt ?? 0, lengths[Strike]);
            _steps = model?.Steps ?? Array.Empty<double>();
            _blend = look.Blend;
            _appear = look.Appear;
            _vanish = look.Vanish;
        }

        /// <summary>Каждый кадр. speed — с какой скоростью существо сдвинулось, м/с.</summary>
        public void Step(Ally a, double now, double dt, double speed)
        {
            Stepped = Struck = false;
            if (a.Mode == AllyMode.Gone && double.IsNaN(_goneAt)) _goneAt = now;
            int clip = double.IsNaN(_goneAt) ? Live(a, now, dt, speed) : Leave(now);

            // Плавный переход: главный клип набирает вес за blend, остальные теряют; сумма — всегда 1.
            Clip = clip;
            double k = _first ? 1 : Math.Min(1, dt / _blend);
            _first = false;
            double sum = 0;
            for (int i = 0; i < Count; i++)
            {
                Weight[i] = i == clip ? Math.Min(1, Weight[i] + k) : Math.Max(0, Weight[i] - k);
                sum += Weight[i];
            }
            for (int i = 0; i < Count; i++) Weight[i] /= sum;
        }

        private int Leave(double now)
        {
            double t = now - _goneAt;
            Time[Vanish] = Math.Min(t, _length[Vanish]);
            // Убито раньше, чем проявилось, — тает с того же места, а не вспыхивает целиком.
            Appear = Math.Min(Appear, 1 - Clamp(t / (_length[Vanish] * _vanish)));
            Done = t >= _length[Vanish];
            return Vanish;
        }

        private int Live(Ally a, double now, double dt, double speed)
        {
            double age = now - a.Born;
            Appear = Clamp(age / (_length[Spawn] * _appear));
            Time[Idle] = Loop(Time[Idle] + dt, _length[Idle]);

            if (a.Mode == AllyMode.Windup)
            {
                double start = a.ActAt - _hitAt;
                if (double.IsNaN(_strikeAt) || _struck)
                {
                    _strikeAt = start;
                    _windupFrom = now;
                    _struck = false;
                }
                if (now < start)
                {
                    Time[Windup] = _length[Windup] * Clamp((now - _windupFrom) / Math.Max(1e-6, start - _windupFrom));
                    return Windup;
                }
            }
            if (!double.IsNaN(_strikeAt))
            {
                double t = now - _strikeAt;
                if (!_struck && t >= _hitAt) _struck = Struck = true;
                if (t < _length[Strike] && t >= 0)
                {
                    Time[Strike] = t;
                    return Strike;
                }
                _strikeAt = double.NaN;
                _struck = false;
            }
            if (age < _length[Spawn])
            {
                Time[Spawn] = age;
                return Spawn;
            }
            if (speed <= Still) return Idle;
            double was = Time[Walk] / _length[Walk];
            double rate = _stride > 0 ? Math.Min(_maxWalk, Math.Max(0.4, speed / _stride)) : _maxWalk;
            double is_ = was + dt * rate / _length[Walk];
            foreach (double s in _steps) if ((was < s && is_ >= s) || is_ - 1 >= s) Stepped = true;
            Time[Walk] = Loop(is_, 1) * _length[Walk];
            return Walk;
        }

        private static double Clamp(double v) => Math.Min(1, Math.Max(0, v));
        private static double Loop(double t, double length) => t - Math.Floor(t / length) * length;
    }
}
