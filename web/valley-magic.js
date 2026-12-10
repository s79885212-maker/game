// Как выглядят изменения мира от магии (src/world/effects.ts): пятна на земле и искры.
//
// Скорость (docs/world/performance.md):
//   • все пятна — один меш (квадрат на клетку, цвет состояния в вершинах); пересобирается, только
//     когда мир изменился, и не чаще render.magic.rebuild секунд. Буферы растут, но не создаются заново;
//   • все искры (огонь, ток) — одно облако Points из render.magic.particles частиц: частицы живут
//     по кругу в одном буфере, в кадре нет new и нет новых объектов сцены.
// Цвет — из data/effects.json (states[].color), никаких эффектов «под конкретное заклинание».

import * as THREE from 'three';

/**
 * @param magic мир из createWorldMagic
 * @param o.ax, o.az, o.ay — сдвиг от координат области к координатам сцены (valley.js)
 * @param o.topAt(x, z) — высота верха (земля или вода) в координатах области
 * @param o.propTop(prop) — высота верха объекта, м (искры над горящим деревом)
 * @param o.quality — render.json → magic
 */
export function createMagicView(magic, { ax, az, ay, topAt, propTop, quality }) {
  const { cell, states } = magic.params;
  const n = magic.n;
  const colors = states.map((s) => new THREE.Color(s.color));
  const glows = states.map((s) => !!s.glow);
  const group = new THREE.Group();
  group.name = 'magic';

  // ---------- пятна на земле ----------
  const geo = new THREE.BufferGeometry();
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: quality.opacity,
    depthWrite: false,
    // Пятно лежит прямо на земле: сдвиг глубины не даёт ему мерцать сквозь неё.
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const patches = new THREE.Mesh(geo, material);
  patches.name = 'magic-patches';
  patches.frustumCulled = false;
  patches.matrixAutoUpdate = false;
  patches.renderOrder = 1;
  patches.visible = false;
  group.add(patches);
  let cap = 0;
  let pos = null;
  let col = null;

  /** Буферы на cells клеток; растут вдвое, чтобы не пересоздавать на каждой новой клетке огня. */
  function ensure(cells) {
    if (cells <= cap) return;
    cap = Math.max(256, cells, cap * 2);
    pos = new Float32Array(cap * 12);
    col = new Float32Array(cap * 12);
    const idx = new Uint32Array(cap * 6);
    for (let k = 0; k < cap; k++) idx.set([k * 4, k * 4 + 2, k * 4 + 1, k * 4 + 1, k * 4 + 2, k * 4 + 3], k * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }

  // Откуда летят искры: x, y, z, разброс, номер состояния — для клеток и объектов.
  let glowAt = new Float32Array(5 * 256);
  let glowCount = 0;
  const pushGlow = (x, y, z, r, s) => {
    if ((glowCount + 1) * 5 > glowAt.length) {
      const next = new Float32Array(glowAt.length * 2);
      next.set(glowAt);
      glowAt = next;
    }
    glowAt.set([x, y, z, r, s], glowCount * 5);
    glowCount++;
  };

  function rebuild() {
    ensure(magic.active.size);
    glowCount = 0;
    let k = 0;
    for (const i of magic.active) {
      const s = magic.cellState[i];
      const c = colors[s - 1];
      const x0 = (i % n) * cell;
      const z0 = Math.floor(i / n) * cell;
      // Четыре угла клетки по рельефу (на воде — по глади), чуть выше земли.
      for (let v = 0; v < 4; v++) {
        const x = x0 + (v & 1) * cell;
        const z = z0 + (v >> 1) * cell;
        const o = k * 12 + v * 3;
        pos[o] = x - ax;
        pos[o + 1] = topAt(x, z) - ay + 0.06;
        pos[o + 2] = z - az;
        col[o] = c.r;
        col[o + 1] = c.g;
        col[o + 2] = c.b;
      }
      if (glows[s - 1]) pushGlow(x0 + cell / 2 - ax, topAt(x0 + cell / 2, z0 + cell / 2) - ay, z0 + cell / 2 - az, cell / 2, s - 1);
      k++;
    }
    for (const i of magic.activeProps) {
      const pr = magic.props[i];
      const st = magic.propState(pr);
      if (!st?.glow || !magic.kindOf(pr)) continue;
      pushGlow(pr.x - ax, pr.y - ay + propTop(pr) * 0.5, pr.z - az, 1.2 * pr.scale, states.indexOf(st));
    }
    if (k) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
    geo.setDrawRange(0, k * 6);
    patches.visible = k > 0;
  }

  // ---------- искры ----------
  const N = quality.particles;
  // Погасшие искры уводим далеко под землю: их отсекает камера, и видеокарта их не рисует.
  const HIDDEN = -1e5;
  const pPos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) pPos[i * 3 + 1] = HIDDEN;
  const pCol = new Float32Array(N * 3);
  const base = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const life = new Float32Array(N);
  const maxLife = new Float32Array(N).fill(1);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const sparks = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({ size: 0.32, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  sparks.name = 'magic-sparks';
  sparks.frustumCulled = false;
  sparks.matrixAutoUpdate = false;
  sparks.visible = false;
  group.add(sparks);
  let next = 0;
  let alive = 0;
  let owed = 0;

  function spawn(dt) {
    owed += glowCount * quality.rate * dt;
    let count = Math.min(Math.floor(owed), quality.maxPerFrame);
    owed -= Math.floor(owed);
    while (count-- > 0) {
      const g = Math.floor(Math.random() * glowCount) * 5;
      const r = glowAt[g + 3];
      const c = colors[glowAt[g + 4]];
      const o = next * 3;
      pPos[o] = glowAt[g] + (Math.random() - 0.5) * 2 * r;
      pPos[o + 1] = glowAt[g + 1] + Math.random() * 0.4;
      pPos[o + 2] = glowAt[g + 2] + (Math.random() - 0.5) * 2 * r;
      vel[o] = (Math.random() - 0.5) * 0.8;
      vel[o + 1] = 1.2 + Math.random() * 2;
      vel[o + 2] = (Math.random() - 0.5) * 0.8;
      base[o] = c.r;
      base[o + 1] = c.g;
      base[o + 2] = c.b;
      if (life[next] <= 0) alive++;
      life[next] = maxLife[next] = 0.6 + Math.random() * 0.7;
      next = (next + 1) % N;
    }
  }

  function moveSparks(dt) {
    if (!alive) return;
    alive = 0;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue;
      const o = i * 3;
      life[i] -= dt;
      if (life[i] <= 0) {
        pPos[o + 1] = HIDDEN;
        continue;
      }
      // Искра тускнеет к концу жизни: при сложении цветов (additive) тёмная — почти прозрачная.
      const k = life[i] / maxLife[i];
      alive++;
      pPos[o] += vel[o] * dt;
      pPos[o + 1] += vel[o + 1] * dt;
      pPos[o + 2] += vel[o + 2] * dt;
      pCol[o] = base[o] * k;
      pCol[o + 1] = base[o + 1] * k;
      pCol[o + 2] = base[o + 2] * k;
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;
  }

  let builtVersion = -1;
  let builtProps = -1;
  let builtAt = -Infinity;

  return {
    group,
    /** Каждый кадр: пятна (если мир изменился) и искры. */
    update(t, dt) {
      if ((magic.version !== builtVersion || magic.propVersion !== builtProps) && t - builtAt >= quality.rebuild) {
        builtVersion = magic.version;
        builtProps = magic.propVersion;
        builtAt = t;
        rebuild();
      }
      if (glowCount) spawn(dt);
      moveSparks(dt);
      sparks.visible = alive > 0 || glowCount > 0;
    },
  };
}
