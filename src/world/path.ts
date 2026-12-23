// Поиск дороги для врагов: A* по клеткам 1×1 м на том же правиле шага, что и ходьба (walk.ts), но без прыжков и лазания.
//
// Дорога ищется не вся сразу, а порциями (advance): за шаг мира — не больше ai.path.cells клеток на всех врагов, чтобы
// кадр не дёргался. Пока дорога ищется, враг пробует пройти сам. Без Math.random и времени: C# (Runtime/Core/World/PathSearch.cs)
// повторяет поиск клетка в клетку, поэтому расстояния здесь — только сложение и умножение, без hypot.

import { MinHeap } from './walk.ts';

/** Как враги ищут дорогу (combat.json → ai.path). */
export interface PathParams {
  /** За столько секунд почти не приблизился к цели — ищет дорогу. */
  after: number;
  /** Один враг ищет не чаще раза в every с. */
  every: number;
  /** Цель ушла от конца дороги дальше этого (м) — ищет новую. */
  repath: number;
  /** Дорога не длиннее detour × расстояние по прямой + slack м (из кармана у самой цели обход длинный). */
  detour: number;
  slack: number;
  /** Клеток за шаг мира на всех врагов. */
  cells: number;
  /** Клеток на один поиск: больше — «дороги нет». */
  maxCells: number;
}

/** Можно ли шагнуть из точки в точку (правило шага + где виду можно ходить). */
export type StepOk = (fx: number, fz: number, tx: number, tz: number) => boolean;

export interface PathSearch {
  /** Раскрыть до budget клеток. Возвращает, сколько раскрыто. */
  advance(budget: number): number;
  done: boolean;
  /** Точки дороги (центры клеток) от начала к цели; null — дороги нет или ещё ищется. */
  path: [number, number][] | null;
}

const NEIGHBOURS: [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];
/** Клетка (ix, iz) → число; область не шире 65536 м. */
const WIDTH = 65536;
/** Дошли — клетка ближе этого к цели, м: сама цель может стоять на камне или у стены. */
const NEAR = 1.5;

/** Дорога из (fx, fz) в (tx, tz) не длиннее limit м. */
export function searchPath(ok: StepOk, fx: number, fz: number, tx: number, tz: number, limit: number, maxCells: number): PathSearch {
  const gx = Math.floor(tx);
  const gz = Math.floor(tz);
  /** Оценка остатка: по прямым и диагоналям до клетки цели (минус NEAR с запасом на диагональ). */
  const rest = (ix: number, iz: number) => {
    const dx = Math.abs(ix - gx);
    const dz = Math.abs(iz - gz);
    const h = Math.max(dx, dz) - Math.min(dx, dz) + Math.min(dx, dz) * Math.SQRT2 - 3;
    return h > 0 ? h : 0;
  };
  const length = new Map<number, number>();
  const prev = new Map<number, number>();
  const closed = new Set<number>();
  const heap = new MinHeap();
  const start = Math.floor(fx) + Math.floor(fz) * WIDTH;
  length.set(start, 0);
  heap.push(start, rest(Math.floor(fx), Math.floor(fz)));

  const s: PathSearch = {
    done: false,
    path: null,
    advance(budget) {
      let used = 0;
      while (!s.done && used < budget) {
        if (!heap.size || closed.size >= maxCells) {
          s.done = true;
          break;
        }
        const [i] = heap.pop();
        if (closed.has(i)) continue;
        closed.add(i);
        used++;
        const ix = i % WIDTH;
        const iz = (i - ix) / WIDTH;
        const x = ix + 0.5;
        const z = iz + 0.5;
        if ((x - tx) * (x - tx) + (z - tz) * (z - tz) <= NEAR * NEAR) {
          s.path = [];
          for (let c: number | undefined = i; c !== undefined; c = prev.get(c)) s.path.push([(c % WIDTH) + 0.5, Math.floor(c / WIDTH) + 0.5]);
          s.path.reverse();
          s.done = true;
          break;
        }
        const g = length.get(i)!;
        for (const [dx, dz, len] of NEIGHBOURS) {
          const j = i + dx + dz * WIDTH;
          if (closed.has(j)) continue;
          const ng = g + len;
          const old = length.get(j);
          if (old !== undefined && ng >= old) continue;
          const f = ng + rest(ix + dx, iz + dz);
          if (f > limit) continue;
          // Половинками: враг идёт мелкими шагами, тонкий ствол между центрами клеток не перепрыгнуть.
          const mx = x + dx * 0.5;
          const mz = z + dz * 0.5;
          if (!ok(x, z, mx, mz) || !ok(mx, mz, x + dx, z + dz)) continue;
          length.set(j, ng);
          prev.set(j, i);
          heap.push(j, f);
        }
      }
      return used;
    },
  };
  return s;
}

/** Пройти ли по прямой (шагами по полметра). */
export function lineClear(ok: StepOk, fx: number, fz: number, tx: number, tz: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(tx - fx, tz - fz) / 0.5));
  let x = fx;
  let z = fz;
  for (let i = 1; i <= n; i++) {
    const nx = fx + ((tx - fx) * i) / n;
    const nz = fz + ((tz - fz) * i) / n;
    if (!ok(x, z, nx, nz)) return false;
    x = nx;
    z = nz;
  }
  return true;
}
