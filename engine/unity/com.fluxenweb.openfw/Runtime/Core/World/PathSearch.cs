// Поиск дороги для врагов (перенос src/world/path.ts): A* по клеткам 1×1 м на правиле шага, без прыжков и лазания.
//
// Дорога ищется порциями (Advance): за шаг мира — не больше ai.path.cells клеток на всех врагов, чтобы кадр не дёргался.
// Поиск повторяет эталон клетка в клетку, поэтому расстояния здесь — только сложение и умножение, а куча — та же, что в WalkGrid.

using System;
using System.Collections.Generic;
using OpenFW.Core;

namespace OpenFW.World
{
    /// <summary>Как враги ищут дорогу (combat.json → ai.path).</summary>
    public sealed class PathParams
    {
        /// <summary>За After с почти не приблизился к цели — ищет дорогу, но не чаще раза в Every с.</summary>
        public double After, Every;
        /// <summary>Цель ушла от конца дороги дальше этого (м) — ищет новую.</summary>
        public double Repath;
        /// <summary>Дорога не длиннее Detour × расстояние по прямой + Slack м.</summary>
        public double Detour, Slack;
        /// <summary>Клеток за шаг мира на всех врагов и на один поиск (больше — «дороги нет»).</summary>
        public int Cells, MaxCells;

        public static PathParams FromJson(Json j) => new PathParams
        {
            After = JsonGet.Num(j["after"]),
            Every = JsonGet.Num(j["every"]),
            Repath = JsonGet.Num(j["repath"]),
            Detour = JsonGet.Num(j["detour"]),
            Slack = JsonGet.Num(j["slack"]),
            Cells = (int)JsonGet.Num(j["cells"]),
            MaxCells = (int)JsonGet.Num(j["maxCells"]),
        };
    }

    /// <summary>Можно ли шагнуть из точки в точку (правило шага + где виду можно ходить).</summary>
    public delegate bool StepOk(double fx, double fz, double tx, double tz);

    /// <summary>Поиск дороги из точки в точку не длиннее limit м.</summary>
    public sealed class PathSearch
    {
        private const double Sqrt2 = 1.4142135623730951;
        /// <summary>Клетка (ix, iz) → число; область не шире 32768 м.</summary>
        private const int Width = 65536;
        /// <summary>Дошли — клетка ближе этого к цели, м: сама цель может стоять на камне или у стены.</summary>
        private const double Near = 1.5;

        private static readonly (int dx, int dz, double len)[] Neighbours =
        {
            (1, 0, 1), (-1, 0, 1), (0, 1, 1), (0, -1, 1),
            (1, 1, Sqrt2), (1, -1, Sqrt2), (-1, 1, Sqrt2), (-1, -1, Sqrt2),
        };

        private readonly StepOk _ok;
        private readonly double _tx, _tz, _limit;
        private readonly int _gx, _gz, _maxCells;
        private readonly Dictionary<int, double> _length = new Dictionary<int, double>();
        private readonly Dictionary<int, int> _prev = new Dictionary<int, int>();
        private readonly HashSet<int> _closed = new HashSet<int>();
        private readonly WalkGrid.MinHeap _heap = new WalkGrid.MinHeap();

        public bool Done { get; private set; }
        /// <summary>Точки дороги (центры клеток) от начала к цели; null — дороги нет или ещё ищется.</summary>
        public List<Vec2> Path { get; private set; }

        public PathSearch(StepOk ok, double fx, double fz, double tx, double tz, double limit, int maxCells)
        {
            _ok = ok;
            _tx = tx;
            _tz = tz;
            _limit = limit;
            _maxCells = maxCells;
            _gx = (int)Math.Floor(tx);
            _gz = (int)Math.Floor(tz);
            int ix = (int)Math.Floor(fx), iz = (int)Math.Floor(fz);
            _length[ix + iz * Width] = 0;
            _heap.Push(ix + iz * Width, Rest(ix, iz));
        }

        /// <summary>Передумали искать.</summary>
        public void Cancel() => Done = true;

        /// <summary>Оценка остатка: по прямым и диагоналям до клетки цели (минус Near с запасом на диагональ).</summary>
        private double Rest(int ix, int iz)
        {
            int dx = Math.Abs(ix - _gx), dz = Math.Abs(iz - _gz);
            double h = Math.Max(dx, dz) - Math.Min(dx, dz) + Math.Min(dx, dz) * Sqrt2 - 3;
            return h > 0 ? h : 0;
        }

        /// <summary>Раскрыть до budget клеток. Возвращает, сколько раскрыто.</summary>
        public int Advance(int budget)
        {
            int used = 0;
            while (!Done && used < budget)
            {
                if (_heap.Count == 0 || _closed.Count >= _maxCells)
                {
                    Done = true;
                    break;
                }
                int i = _heap.Pop(out _);
                if (!_closed.Add(i)) continue;
                used++;
                int ix = i % Width, iz = i / Width;
                double x = ix + 0.5, z = iz + 0.5;
                if ((x - _tx) * (x - _tx) + (z - _tz) * (z - _tz) <= Near * Near)
                {
                    Finish(i);
                    break;
                }
                Open(i, ix, iz, x, z);
            }
            return used;
        }

        private void Open(int i, int ix, int iz, double x, double z)
        {
            double g = _length[i];
            foreach (var (dx, dz, len) in Neighbours)
            {
                int j = i + dx + dz * Width;
                if (_closed.Contains(j)) continue;
                double ng = g + len;
                if (_length.TryGetValue(j, out double old) && ng >= old) continue;
                double f = ng + Rest(ix + dx, iz + dz);
                if (f > _limit) continue;
                // Половинками: враг идёт мелкими шагами, тонкий ствол между центрами клеток не перепрыгнуть.
                double mx = x + dx * 0.5, mz = z + dz * 0.5;
                if (!_ok(x, z, mx, mz) || !_ok(mx, mz, x + dx, z + dz)) continue;
                _length[j] = ng;
                _prev[j] = i;
                _heap.Push(j, f);
            }
        }

        private void Finish(int cell)
        {
            Path = new List<Vec2>();
            int c = cell;
            while (true)
            {
                Path.Add(new Vec2(c % Width + 0.5, c / Width + 0.5));
                if (!_prev.TryGetValue(c, out c)) break;
            }
            Path.Reverse();
            Done = true;
        }

        /// <summary>Пройти ли по прямой (шагами по полметра).</summary>
        public static bool LineClear(StepOk ok, double fx, double fz, double tx, double tz)
        {
            int n = (int)Math.Max(1, Math.Ceiling(Geo.Hypot(tx - fx, tz - fz) / 0.5));
            double x = fx, z = fz;
            for (int i = 1; i <= n; i++)
            {
                double nx = fx + ((tx - fx) * i) / n, nz = fz + ((tz - fz) * i) / n;
                if (!ok(x, z, nx, nz)) return false;
                x = nx;
                z = nz;
            }
            return true;
        }
    }
}
