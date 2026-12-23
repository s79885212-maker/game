// Подгрузка подробных моделей по расстоянию: какой уровень подробности рисовать, пока подробный не загрузился,
// и в каком порядке грузить. Без three.js и без браузера — проверяется в tests/model-stream.test.ts.
//
// Уровень — { from, ready }: с какого расстояния он нужен и загружен ли. Уровни идут по возрастанию from,
// первый — самый подробный (from 0). Долина открывается с дальними уровнями, ближние догружаются.

/**
 * Между какими расстояниями рисовать каждый уровень: [{ near, until }] или null — ещё не загружен.
 * Место незагруженного занимает следующий, более простой: вблизи пока стоит упрощённый дом, а не пустота.
 * За последним загруженным ничего нет — он виден до конца.
 */
export function levelRanges(levels) {
  let near = 0;
  const last = levels.findLastIndex((l) => l.ready);
  return levels.map((l, i) => {
    if (!l.ready) return null;
    const range = { near, until: i === last ? Infinity : levels[i + 1].from };
    near = range.until;
    return range;
  });
}

/**
 * Очередь загрузки: одновременно не больше parallel, ближние — первыми, при равном расстоянии — тот, что проще
 * (он скорее закроет место). Перед каждым отбором объектов — begin(), затем want() на каждый нужный уровень и
 * pump(): чего маг больше не касается (ушёл, перенёсся), то из очереди выпадает само.
 * load(level) возвращает обещание; уровень, который не загрузился, помечается failed и больше не запрашивается.
 */
export function createModelQueue(parallel, load) {
  const waiting = new Map(); // уровень → расстояние до ближайшего объекта
  const running = new Set();

  function pump() {
    while (running.size < parallel && waiting.size) {
      let next = null;
      let best = Infinity;
      for (const [level, d] of waiting) {
        if (next && (d > best || (d === best && level.from <= next.from))) continue;
        next = level;
        best = d;
      }
      waiting.delete(next);
      start(next);
    }
  }

  async function start(level) {
    running.add(level);
    try {
      await load(level);
    } catch (err) {
      console.warn('Подробная модель не загрузилась — остаётся упрощённая.', err);
    }
    if (!level.ready) level.failed = true;
    running.delete(level);
    pump();
  }

  return {
    begin: () => waiting.clear(),
    want(level, distance) {
      if (level.ready || level.failed || running.has(level)) return;
      if (!(waiting.get(level) <= distance)) waiting.set(level, distance);
    },
    pump,
    /** Сколько уровней ещё грузится или ждёт. */
    left: () => waiting.size + running.size,
  };
}
