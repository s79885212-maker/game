// Долгая работа порциями: каждый кадр — не дольше budget мс, остальное — в следующих кадрах. Так пересборка травы
// не задерживает кадр. Без three.js и без браузера — проверяется в tests/frame-slices.test.ts.
//
// Работа — генератор (function*): yield — место, где её можно прервать. Результат она показывает сама, в самом конце.

/** @param budget — мс на кадр; @param clock — часы в мс (в тестах — свои). */
export function createFrameSlices(budget, clock = () => performance.now()) {
  const queue = [];
  return {
    /** Поставить в очередь. Работы идут по порядку. */
    add(job) {
      queue.push(job);
    },
    /** Доделать прямо сейчас, сколько бы ни заняло. */
    finish(job) {
      while (!job.next().done);
      const i = queue.indexOf(job);
      if (i >= 0) queue.splice(i, 1);
    },
    /** Раз в кадр: работать, пока не кончится время. Хотя бы одну порцию сделает всегда. */
    run() {
      if (!queue.length) return;
      const end = clock() + budget;
      do {
        if (queue[0].next().done) queue.shift();
      } while (queue.length && clock() < end);
    },
    /** Сколько работ не доделано. */
    left: () => queue.length,
  };
}
