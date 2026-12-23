// Карта объектов по квадратам: какие места вообще стоит проверять в этом кадре. Без three.js и без браузера —
// проверяется в tests/prop-grid.test.ts.
//
// Объектов в долине десятки тысяч, а в кадре — сотни. Поэтому сначала отсеиваются целые квадраты cell×cell м
// (далеко, за спиной камеры), и только в оставшихся объекты проверяются по одному. Квадрат знает сферу, в которую
// влезают все его объекты целиком, поэтому отсев никогда не выбрасывает то, что видно.

/** Шар вокруг объекта: { x, y, z, r }. */

/**
 * @param cell — сторона квадрата, м.
 * add(owner, balls, points) — объекты одного слоя (меша): balls[i] — шар объекта i, points[i] — точка, от которой
 *   считается уровень подробности ({ x, y, z }); номера i потом отдаёт cells[].entries.
 * cells — квадраты: { x, y, z, r, entries: [{ owner, items: Int32Array }] }; r — радиус общей сферы.
 */
export function createPropGrid(cell) {
  const byKey = new Map();
  const cells = [];

  function cellAt(x, z) {
    const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    let c = byKey.get(key);
    if (!c) {
      // Середина по высоте — от первого объекта: склоны внутри квадрата доберёт радиус.
      byKey.set(key, (c = { x: (Math.floor(x / cell) + 0.5) * cell, y: NaN, z: (Math.floor(z / cell) + 0.5) * cell, r: 0, entries: [] }));
      cells.push(c);
    }
    return c;
  }

  function add(owner, balls, points) {
    const lists = new Map();
    balls.forEach((b, i) => {
      const p = points[i];
      const c = cellAt(p.x, p.z);
      if (Number.isNaN(c.y)) c.y = p.y;
      c.r = Math.max(c.r, Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z) + b.r, Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z));
      const list = lists.get(c);
      if (list) list.push(i);
      else lists.set(c, [i]);
    });
    for (const [c, list] of lists) c.entries.push({ owner, items: Int32Array.from(list) });
  }

  return { cells, add };
}
