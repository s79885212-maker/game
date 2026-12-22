// Вид воина без движка: ярость (аура, кольцо, угли — перенос web/rage.js) и дуга взмаха клинка (web/scene.js → slashTrail).
// Здесь только числа и формы; Unity лишь рисует то, что отсюда вышло. Все параметры — data/warrior.json (inner.look, strikeLook).
// Проверка — HeroArmsTests (Rage*, Slash*).

using System;
using System.Collections.Generic;
using OpenFW.Spell;

namespace OpenFW.World
{
    /// <summary>Что показать от ярости в этом кадре.</summary>
    public struct RageFrame
    {
        public bool Visible;
        /// <summary>Насколько разгорелась (0…maxGlow).</summary>
        public double Level;
        public double AuraOpacity, RingOpacity, EmberOpacity;
        /// <summary>Пульсация: аура по x и z, кольцо — равномерно.</summary>
        public double AuraScaleX, AuraScaleZ, RingScale;
    }

    /// <summary>Ярость воина: плавно разгорается и гаснет, пульсирует; угли поднимаются по спирали (один буфер, без новых объектов).</summary>
    public sealed class RageGlow
    {
        private readonly RageLook _look;
        private double _target, _level;
        private bool _visible;
        private readonly double[] _angle, _spin, _phase, _speed;

        /// <summary>Положение углей относительно ног: заполняется Step. Метры, y — вверх, z — вперёд-назад не важен (кольцо).</summary>
        public double[] X { get; }
        public double[] Y { get; }
        public double[] Z { get; }

        public RageGlow(RageLook look, double seed = 1)
        {
            _look = look;
            int n = look.Embers;
            _angle = new double[n];
            _spin = new double[n];
            _phase = new double[n];
            _speed = new double[n];
            X = new double[n];
            Y = new double[n];
            Z = new double[n];
            var rng = new Rng(seed);
            for (int i = 0; i < n; i++)
            {
                _angle[i] = rng.Next() * Math.PI * 2;
                _spin[i] = (rng.Next() - 0.5) * 2.4;
                _phase[i] = rng.Next();
                _speed[i] = 0.6 + rng.Next() * 0.8;
            }
        }

        public int Embers => _angle.Length;
        public bool Visible => _visible;

        /// <summary>Сила усиления: 0 — погасить, больше — ярче (не выше maxGlow).</summary>
        public void Set(double power)
        {
            _target = power > 0 ? Math.Min(_look.MaxGlow, power) : 0;
            if (_target > 0) _visible = true;
        }

        /// <summary>Каждый кадр: t — время игры, dt — шаг. Погасла и доросла до нуля — Visible = false, угли не считаются.</summary>
        public RageFrame Step(double t, double dt)
        {
            if (!_visible) return new RageFrame();
            _level += (_target - _level) * Math.Min(1, dt * _look.Fade);
            if (_target == 0 && _level < 0.02)
            {
                _level = 0;
                _visible = false;
                return new RageFrame();
            }
            double pulse = 0.75 + 0.25 * Math.Sin(t * _look.Pulse);
            for (int i = 0; i < _angle.Length; i++)
            {
                _phase[i] += dt * _look.Rise * _speed[i] / _look.Height;
                if (_phase[i] > 1) _phase[i] -= 1;
                _angle[i] += _spin[i] * dt;
                double h = _phase[i];
                double r = _look.Radius * (1 - h * 0.6) * (0.7 + 0.3 * Math.Sin(_angle[i] * 3 + t));
                X[i] = Math.Cos(_angle[i]) * r;
                Y[i] = h * _look.Height;
                Z[i] = Math.Sin(_angle[i]) * r;
            }
            return new RageFrame
            {
                Visible = true,
                Level = _level,
                AuraOpacity = _look.Aura * _level * pulse,
                RingOpacity = _look.Aura * 1.4 * _level * pulse,
                EmberOpacity = Math.Min(1, _level),
                AuraScaleX = 1 + 0.06 * Math.Sin(t * _look.Pulse * 1.7),
                AuraScaleZ = 1 + 0.06 * Math.Cos(t * _look.Pulse * 1.3),
                RingScale = 1 + 0.12 * pulse,
            };
        }

        /// <summary>
        /// Яркость аурного конуса по высоте k (0 — у ног, 1 — макушка): ярко внизу, гаснет кверху. Градиент цветами вершин —
        /// при сложении цветов чёрная вершина не видна.
        /// </summary>
        public static double AuraShade(double k) => Math.Pow(1 - k, 1.6);
    }

    /// <summary>Дуга взмаха: полукольцо шириной приёма между from и to долями дальности. Углы — от направления удара (вперёд — 0).</summary>
    public static class SlashShape
    {
        /// <summary>
        /// Пары точек дуги от левого края к правому: внутренняя и внешняя. Локальные метры: x — вправо, z — вперёд.
        /// arcDeg ≥ 360 рисуется как 359 (кольцо без шва, как в песочнице).
        /// </summary>
        public static List<(double InX, double InZ, double OutX, double OutZ)> Ring(SlashLook look, double reach, double arcDeg)
        {
            double arc = Math.Min(arcDeg, 359) * Math.PI / 180;
            var points = new List<(double, double, double, double)>(look.Segments + 1);
            for (int i = 0; i <= look.Segments; i++)
            {
                double a = -arc / 2 + arc * i / look.Segments;
                double s = Math.Sin(a), c = Math.Cos(a);
                points.Add((s * reach * look.From, c * reach * look.From, s * reach * look.To, c * reach * look.To));
            }
            return points;
        }

        /// <summary>Цвет взмаха: зачарование клинка, иначе свечение оружия, иначе общий цвет (strikeLook.slash.color).</summary>
        public static string Color(string enchant, string glow, SlashLook look) => !string.IsNullOrEmpty(enchant) ? enchant : !string.IsNullOrEmpty(glow) ? glow : look.Color;

        /// <summary>Яркость в долю k (0…1) жизни взмаха или стрелы: гаснет линейно.</summary>
        public static double Fade(double opacity, double k) => opacity * (1 - Math.Min(1, Math.Max(0, k)));
    }
}
