// Много одинаковых мелочей вокруг камеры (трава, цветы, камешки): рисуются только квадраты, попавшие в кадр.
//
// Мелочь разложена по квадратам cell×cell м. Когда она пересобрана — begin(), put() на каждую штуку, end().
// Каждый кадр — cull(camera): какие квадраты в кадре. Набор не изменился — ничего не делаем; изменился —
// переписываем видимое в начало буфера меша и отправляем в видеокарту только его.
// Штук тысячи, поэтому всё лежит в числовых массивах: на каждую травинку объект не создаётся.

import * as THREE from 'three';
import { sendRange } from './valley-shared.js';

/** Запас на ветер: кончик травинки отклоняется меньше чем на пятую часть высоты (models.js → grassMaterial). */
const WIND = 1.2;

/**
 * @param meshes — InstancedMesh одного слоя мелочи; @param cap — их ёмкость;
 * @param radius — дальше этого от камеры мелочи нет, м; @param cell — сторона квадрата, м.
 */
export function createCellInstances(meshes, cap, radius, cell) {
  // Квадраты вокруг камеры: side×side, номер квадрата — ряд × side + столбец. У каждого — коробка из шести чисел
  // (от x, y, z; до x, y, z), в которую мелочь влезает целиком.
  const side = 2 * (Math.ceil(radius / cell) + 1) + 1;
  const boxes = new Float32Array(side * side * 6);
  const seen = new Uint8Array(side * side);
  const layers = new Map(
    meshes.map((mesh) => {
      mesh.setColorAt(0, new THREE.Color(1, 1, 1)); // сразу завести буфер цветов
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const { center, radius: r } = mesh.geometry.boundingSphere;
      return [mesh, {
        mesh,
        reach: (center.length() + r) * WIND,
        count: 0,
        // Как пришло из put(): в каком квадрате, матрица, цвет.
        raw: { cell: new Uint16Array(cap), matrix: new Float32Array(cap * 16), color: new Float32Array(cap * 3) },
        // То же по порядку квадратов: у квадрата c — штуки от start[c] до start[c + 1].
        matrix: new Float32Array(cap * 16),
        color: new Float32Array(cap * 3),
        start: new Uint16Array(side * side + 1),
      }];
    }),
  );
  let x0 = 0; // угол квадрата номер 0
  let z0 = 0;
  let fresh = false;
  const projView = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const box = new THREE.Box3();

  return {
    /** Начать сборку заново вокруг места (x, z). */
    begin(x, z) {
      x0 = (Math.floor(x / cell) - (side - 1) / 2) * cell;
      z0 = (Math.floor(z / cell) - (side - 1) / 2) * cell;
      for (let i = 0; i < boxes.length; i++) boxes[i] = i % 6 < 3 ? Infinity : -Infinity;
      for (const l of layers.values()) l.count = 0;
    },
    /** Штука меша mesh: место at (Vector3), матрица (Matrix4), размер scale, цвет (Color). Что лишнее сверх cap — не рисуется. */
    put(mesh, at, matrix, scale, color) {
      const l = layers.get(mesh);
      if (l.count >= cap) return;
      const clamp = (k) => Math.max(0, Math.min(side - 1, k));
      const c = clamp(Math.floor((at.z - z0) / cell)) * side + clamp(Math.floor((at.x - x0) / cell));
      const r = l.reach * scale;
      const b = c * 6;
      boxes[b] = Math.min(boxes[b], at.x - r);
      boxes[b + 1] = Math.min(boxes[b + 1], at.y - r);
      boxes[b + 2] = Math.min(boxes[b + 2], at.z - r);
      boxes[b + 3] = Math.max(boxes[b + 3], at.x + r);
      boxes[b + 4] = Math.max(boxes[b + 4], at.y + r);
      boxes[b + 5] = Math.max(boxes[b + 5], at.z + r);
      l.raw.cell[l.count] = c;
      matrix.toArray(l.raw.matrix, l.count * 16);
      color.toArray(l.raw.color, l.count * 3);
      l.count++;
    },
    /** Разложить собранное по порядку квадратов (сортировка подсчётом). */
    end() {
      for (const { raw, matrix, color, start, count } of layers.values()) {
        // start[c + 1] — сначала сколько штук в квадрате c, потом где он кончается.
        start.fill(0);
        for (let i = 0; i < count; i++) start[raw.cell[i] + 1]++;
        for (let c = 1; c < start.length; c++) start[c] += start[c - 1];
        // Раскладываем с конца: start[c + 1] отступает до начала квадрата c, а значит start сдвинут на один.
        for (let i = count - 1; i >= 0; i--) {
          const n = --start[raw.cell[i] + 1];
          for (let k = 0; k < 16; k++) matrix[n * 16 + k] = raw.matrix[i * 16 + k];
          for (let k = 0; k < 3; k++) color[n * 3 + k] = raw.color[i * 3 + k];
        }
        start.copyWithin(0, 1);
        start[start.length - 1] = count;
      }
      fresh = true;
    },
    /** Каждый кадр: оставить в мешах только квадраты в кадре. */
    cull(camera) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      let changed = fresh;
      for (let c = 0; c < seen.length; c++) {
        const b = c * 6;
        let now = 0;
        if (boxes[b] < boxes[b + 3]) {
          box.min.fromArray(boxes, b);
          box.max.fromArray(boxes, b + 3);
          now = frustum.intersectsBox(box) ? 1 : 0;
        }
        if (now !== seen[c]) changed = true;
        seen[c] = now;
      }
      if (!changed) return;
      fresh = false;
      for (const { mesh, matrix, color, start } of layers.values()) {
        let n = 0;
        for (let c = 0; c < seen.length; c++) {
          if (!seen[c]) continue;
          const from = start[c];
          // Соседние видимые квадраты лежат подряд — копируем одним куском.
          while (c + 1 < seen.length && seen[c + 1]) c++;
          const to = start[c + 1];
          if (to === from) continue;
          mesh.instanceMatrix.array.set(matrix.subarray(from * 16, to * 16), n * 16);
          mesh.instanceColor.array.set(color.subarray(from * 3, to * 3), n * 3);
          n += to - from;
        }
        mesh.count = n;
        mesh.visible = n > 0;
        if (n) sendRange(mesh, 0, n);
      }
    },
    /** Сколько мелочи вокруг всего — вместе с той, что не в кадре. */
    total() {
      let n = 0;
      for (const l of layers.values()) n += l.count;
      return n;
    },
  };
}
