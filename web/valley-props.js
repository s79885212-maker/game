// Объекты долины (data/props.json): один InstancedMesh на вид и уровень подробности, отбор видимых экземпляров каждый кадр,
// подробные модели догружаются по мере приближения (model-stream.js).

import * as THREE from 'three';
import { propVariant } from './world/props.js';
import { flowMaterial, glowMaterial, foliageMaterial, partsGeometry, UNIT_GEOMETRY, vertexColorMaterial } from './models.js';
import { createModelQueue, levelRanges } from './model-stream.js';
import { createPropGrid } from './prop-grid.js';
import { freeze, sendRange, speckle } from './valley-shared.js';

export function createProps(valley) {
  const { render, loadLevel, propModels, props, kindById, water, ax, ay, az, kindTop, effects, magic } = valley;

  /** InstancedMesh объектов — по одному на вид. */
  const propMeshes = [];
  /** Объекты одного вида и варианта: { levels, pending — ещё не загруженные уровни, addMissing, meshes }. */
  const propGroups = [];
  /** Все объекты по квадратам карты: отбор смотрит только ближние (prop-grid.js). */
  const grid = createPropGrid(render.props.cell);
  /** Подробные модели грузятся по мере приближения (render.json → props.ahead, model-stream.js). */
  const modelQueue = createModelQueue(render.props.parallel, async (level) => {
    await loadLevel(level);
    for (const g of propGroups) if (g.levels.includes(level)) g.addMissing();
    lastCam.props = -1; // отобрать объекты заново: появился новый уровень
  });

  /**
   * Вид объекта — одна склеенная геометрия (3D-модель из webModel или фигуры с цветом в вершинах) и один InstancedMesh на все
   * экземпляры: вид рисуется одним вызовом. Какие экземпляры рисовать, решает cullProps.
   * Уровни подробности (props.json → webLods: дом вблизи, упрощённый, коробка вдали) — свой InstancedMesh на уровень (появляется, когда модель загрузилась),
   * у каждого — промежуток расстояний [near, until): экземпляр рисует тот уровень, в чей промежуток он попал.
   * Тень отбрасывают высокие твёрдые виды (render.shadow.casterHeight, radius > 0).
   */
  function buildProps() {
    const g = new THREE.Group();
    g.name = 'props';
    const { far, smallHeight, smallFar } = render.props;
    // Вид → его объекты. Плюс «запасные» меши для видов, в которые объекты превращаются от магии
    // (props.json → becomes: дерево → пень): в них те же места, но видны только превращённые.
    // Вариант модели (сосна высокая, кривая, молодая) — свой меш: объект берёт вариант по своему месту.
    const byKind = new Map();
    const add = (key, kindId, p, alt) => {
      const n = propModels.get(kindId)?.length ?? 1;
      const variant = propVariant(p, n);
      key = `${key}#${variant}`;
      let g = byKind.get(key);
      if (!g) byKind.set(key, (g = { kindId, variant, list: [], alt }));
      g.list.push(p);
    };
    for (const p of props) add(p.kind, p.kind, p, false);
    for (const p of props) {
      for (const to of new Set(Object.values(kindById.get(p.kind).becomes ?? {}))) if (to) add(`→${to}`, to, p, true);
    }
    const units = {};
    const unit = (shape) => (units[shape] ??= UNIT_GEOMETRY[shape]());
    // Вид → уровни подробности [{ geometry, map, from }]: из моделей, а нет моделей — фигуры одним уровнем.
    const levelsByKind = new Map();
    const kindLevels = (kind, variant) => {
      const models = propModels.get(kind.id);
      if (models) return models[variant] ?? models[0];
      if (!levelsByKind.has(kind.id)) levelsByKind.set(kind.id, [{ geometry: partsGeometry(kind.parts, unit), map: null, from: 0, ready: true }]);
      return levelsByKind.get(kind.id);
    };
    const material = vertexColorMaterial();
    // Модели с текстурой (атлас набора зданий): один материал на текстуру — все дома с атласом одним материалом.
    const textured = new Map();
    // Природа (атлас листвы) — свой материал: вырез по альфе и ветер (foliageMaterial), тоже один на атлас.
    const fallMaterial = (map) => {
      const m = flowMaterial(map);
      water?.view.paintFall(m); // струи разной скорости — valley-water.js
      return m;
    };
    const materialFor = (map, foliage, flow) => {
      if (!map) return material;
      const key = flow ? `flow:${map.uuid}` : foliage ? `foliage:${map.uuid}` : map.uuid;
      if (!textured.has(key)) textured.set(key, flow ? fallMaterial(map) : foliage ? foliageMaterial(map) : glowMaterial(new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide })));
      return textured.get(key);
    };
    // Общие для всех слоёв — и для тех, что появятся позже, когда догрузится подробная модель.
    const offset = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const at = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const tint = new THREE.Color();
    let n = 0;
    for (const { kindId, variant, list, alt } of byKind.values()) {
      const kind = kindById.get(kindId);
      const levels = kindLevels(kind, variant);
      const tintBase = n; // оттенок экземпляра — один на всех уровнях, иначе дом меняет цвет при смене уровня
      n += list.length;
      const group = { levels, pending: [], meshes: [], addMissing };
      const built = new Set(); // уровни, у которых уже есть меш
      /** Меши загруженных, но ещё не построенных уровней; промежутки расстояний — заново у всех. */
      function addMissing() {
        levels.forEach((l, level) => {
          if (!l.ready || built.has(l)) return;
          built.add(l);
          addLayer(l, level, false);
          if (l.water) addLayer(l.water, level, true); // бегущая вода (водопад) — своим мешем поверх
        });
        const ranges = levelRanges(levels);
        for (const mesh of group.meshes) Object.assign(mesh.userData, ranges[mesh.userData.level]);
        group.pending = levels.filter((l) => !l.ready && !l.failed);
      }
      function addLayer({ geometry: geo, map, foliage }, level, flow) {
        const mesh = new THREE.InstancedMesh(geo, materialFor(map, foliage, flow), list.length);
        if (flow) mesh.renderOrder = 1; // после глади реки: полотно висит перед ней
        // Сфера вокруг экземпляра — для проверки «в кадре ли он». Модель «как сделана» (modelFit: origin) может
        // стоять не серединой над точкой (кузня с навесом), поэтому центр сферы — свой у модели, с поворотом.
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const bs = geo.boundingSphere;
        const spheres = list.map((p) => {
          offset.copy(bs.center).multiplyScalar(p.scale).applyAxisAngle(up, p.rot);
          return { x: p.x - ax + offset.x, y: p.y - ay + offset.y, z: p.z - az + offset.z, r: bs.radius * p.scale };
        });
        list.forEach((p, i) => {
          q.setFromAxisAngle(up, p.rot);
          m.compose(at.set(p.x - ax, p.y - ay, p.z - az), q, scale.setScalar(p.scale));
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, tint.setScalar(0.88 + speckle(tintBase + i, 7) * 0.22));
        });
        const height = kindTop.get(kind.id);
        // Тень — только от высокого и твёрдого (radius > 0): тростник и кусты тень почти не дают.
        mesh.castShadow = height >= render.shadow.casterHeight && kind.radius > 0;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere(); // по всем экземплярам — для луча клика
        mesh.frustumCulled = false; // отбор — свой, по экземплярам (cullProps)
        mesh.userData = {
          props: list, // клик по объекту → точка у его основания (propBase)
          spheres,
          far: height < smallHeight ? smallFar : far,
          // Уровень подробности: рисует экземпляры от near до until метров (от камеры до точки объекта) — levelRanges.
          level,
          near: 0,
          until: Infinity,
          // Итог отбора (startLayer): сколько рисовать, до ближайшего (м), какие ячейки переписаны.
          count: 0,
          nearest: Infinity,
          closest: Infinity,
          from: Infinity,
          to: -1,
          group,
          all: { matrix: mesh.instanceMatrix.array.slice(), color: mesh.instanceColor.array.slice() },
          slots: Int32Array.from(list, (_, i) => i), // ячейка буфера → номер экземпляра в list
          tinted: new Uint8Array(list.length), // в ячейке лежит цвет состояния (горит, лёд) — при смене переписать
          kindId,
          alt, // запасной меш: рисует только объекты, которые магия превратила в этот вид
        };
        mesh.count = 0; // что рисовать, решит cullProps
        propMeshes.push(freeze(mesh));
        grid.add(mesh, spheres, list.map((p) => ({ x: p.x - ax, y: p.y - ay, z: p.z - az })));
        group.meshes.push(mesh);
        g.add(mesh);
      }
      addMissing();
      propGroups.push(group);
    }
    for (const geo of Object.values(units)) geo.dispose();
    return freeze(g);
  }

  const frustum = new THREE.Frustum();
  const projView = new THREE.Matrix4();
  const lastCam = { pos: new THREE.Vector3(NaN, 0, 0), quat: new THREE.Quaternion(), player: new THREE.Vector3(), props: -1, mirror: null };
  const stateColors = effects.states.map((s) => new THREE.Color(s.color));
  const sphere = new THREE.Sphere();
  const shadowReach = render.shadow.radius * 1.5;
  /** Откуда смотрим в этом отборе. changed — магия изменила объекты; пока нет (почти всегда), вид объекта не спрашиваем: запасные меши пусты. */
  const view = { cam: null, player: null, mirrorY: null, changed: false };

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  /** Шар ball на высоте y в кадре (у отражения в воде высота своя). */
  function inFrustum(ball, y) {
    sphere.center.set(ball.x, y, ball.z);
    sphere.radius = ball.r;
    return frustum.intersectsSphere(sphere);
  }

  /**
   * Какие экземпляры рисовать: в кадре камеры и не дальше дальности вида (far/smallFar) — плюс те,
   * что рядом с магом и отбрасывают тень (тень от дерева за спиной камеры видна в кадре).
   * Отобранные переписываются в начало буфера, mesh.count — сколько их; в видеокарту уходит только переписанное. Пересчёт — только когда
   * камера или маг сдвинулись: на месте кадр берёт прошлый отбор.
   */
  function cullProps(camera, playerPos) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // Вода в кадре отражает и то, что само в кадр не попало (верхушки деревьев над экраном).
    const mirrorY = render.water.reflection.enabled ? (water?.levelInView(camera) ?? null) : null;
    water?.view.setLevel(mirrorY);
    const moved =
      lastCam.mirror !== mirrorY ||
      lastCam.pos.distanceTo(camera.position) > 0.25 ||
      lastCam.quat.angleTo(camera.quaternion) > 0.01 ||
      lastCam.player.distanceTo(playerPos) > 0.5 ||
      lastCam.props !== magic.propVersion; // магия изменила объекты: сгорели, замёрзли, вернулись
    if (!moved) return;
    lastCam.pos.copy(camera.position);
    lastCam.quat.copy(camera.quaternion);
    lastCam.player.copy(playerPos);
    lastCam.props = magic.propVersion;
    lastCam.mirror = mirrorY;
    view.cam = camera.position;
    view.player = playerPos;
    view.mirrorY = mirrorY;
    view.changed = magic.activeProps.size > 0;
    modelQueue.begin();
    const watch = pendingReach();
    for (const mesh of propMeshes) startLayer(mesh.userData);
    // Сначала — целые квадраты карты: далёкие и те, что за спиной, отпадают сразу (prop-grid.js).
    for (const cell of grid.cells) {
      const dc = distance(cell, camera.position);
      const closestInCell = dc - cell.r;
      const mirrored = mirrorY !== null && closestInCell < render.water.reflection.props && inFrustum(cell, 2 * mirrorY - cell.y);
      const seen = mirrored || (closestInCell < render.props.far && inFrustum(cell, cell.y));
      const shades = Math.hypot(cell.x - playerPos.x, cell.z - playerPos.z) - cell.r < shadowReach;
      const loads = closestInCell < watch;
      if (!seen && !shades && !loads) continue;
      for (const { owner: mesh, items } of cell.entries) {
        const u = mesh.userData;
        if (u.alt && !view.changed) continue;
        // Подробная модель ещё не загружена — следим, как близко маг: пора ли её грузить.
        const pending = loads && u.group.pending.length > 0 && u.group.meshes[0] === mesh;
        if (!pending) {
          const casts = shades && mesh.castShadow;
          if (!casts && (!seen || closestInCell >= u.far)) continue;
          if (closestInCell >= u.until || dc + cell.r < u.near) continue; // весь квадрат — на другом уровне подробности
        }
        cullCell(mesh, items, pending);
      }
    }
    for (const mesh of propMeshes) finishLayer(mesh);
    for (const { pending, levels, meshes } of propGroups) {
      if (!pending.length || !meshes.length) continue;
      const { closest, far } = meshes[0].userData;
      for (const level of pending) if (closest < loadFrom(levels, level, far)) modelQueue.want(level, closest);
    }
    modelQueue.pump();
  }

  /** Объекты items одного меша из одного квадрата: какие рисовать — в буфер меша. */
  function cullCell(mesh, items, pending) {
    const u = mesh.userData;
    const { cam, player, mirrorY, changed } = view;
    const { spheres, far, kindId, props: list, near, until } = u;
    const lods = near > 0 || until < Infinity || pending;
    for (const i of items) {
      let state = null;
      if (changed) {
        const now = magic.kindOf(list[i]);
        if (!now || now.id !== kindId) continue; // сгорело, раскололось или стало другим видом
        state = magic.propState(list[i]);
      }
      if (lods) {
        // Не свой уровень подробности — экземпляр рисует соседний меш того же вида.
        const p = list[i];
        const dl = Math.hypot(p.x - ax - cam.x, p.y - ay - cam.y, p.z - az - cam.z);
        if (dl < u.closest) u.closest = dl;
        if (dl < near || dl >= until) continue;
      }
      const s = spheres[i];
      const d = distance(s, cam) - s.r;
      const inView =
        (d < far && inFrustum(s, s.y)) ||
        (mirrorY !== null && d < render.water.reflection.props && far >= render.props.far && inFrustum(s, 2 * mirrorY - s.y));
      const castsHere = mesh.castShadow && Math.hypot(s.x - player.x, s.z - player.z) - s.r < shadowReach;
      if (!inView && !castsHere) continue;
      if (d < u.nearest) u.nearest = d;
      putInstance(mesh, i, state);
    }
  }

  /** Ближе скольких метров до объекта пора грузить уровень level: там, где он нужен, и ещё ahead м. */
  const loadFrom = (levels, level, far) => (levels[levels.indexOf(level) + 1]?.from ?? far) + render.props.ahead;

  /** Дальше стольких метров ни одну ещё не загруженную модель ждать не надо; всё загружено — 0. */
  function pendingReach() {
    let reach = 0;
    for (const { pending, levels, meshes } of propGroups) {
      if (meshes.length) for (const level of pending) reach = Math.max(reach, loadFrom(levels, level, meshes[0].userData.far));
    }
    return reach;
  }

  /** Перед отбором: в меше пока никого, ничего не переписано. */
  function startLayer(u) {
    u.count = 0;
    u.nearest = Infinity; // дальние меши не отражаются (valley-water.js)
    u.closest = Infinity;
    u.from = Infinity;
    u.to = -1;
  }

  /** Экземпляр i — в следующую ячейку буфера. Лежит там с прошлого раза — переписывать нечего. */
  function putInstance(mesh, i, state) {
    const u = mesh.userData;
    const n = u.count++;
    if (u.slots[n] === i && !state && !u.tinted[n]) return;
    const col = mesh.instanceColor.array;
    mesh.instanceMatrix.array.set(u.all.matrix.subarray(i * 16, i * 16 + 16), n * 16);
    col.set(u.all.color.subarray(i * 3, i * 3 + 3), n * 3);
    if (state) {
      // Цвет состояния поверх своего: горящее дерево рыжее, замёрзшее — белёсое.
      const c = stateColors[effects.states.indexOf(state)];
      col[n * 3] = col[n * 3] * 0.4 + c.r * 0.6;
      col[n * 3 + 1] = col[n * 3 + 1] * 0.4 + c.g * 0.6;
      col[n * 3 + 2] = col[n * 3 + 2] * 0.4 + c.b * 0.6;
    }
    u.slots[n] = i;
    u.tinted[n] = state ? 1 : 0;
    if (n < u.from) u.from = n;
    u.to = n;
  }

  /** После отбора: сколько рисовать и какой кусок буфера отправить в видеокарту — только переписанный. */
  function finishLayer(mesh) {
    const u = mesh.userData;
    mesh.count = u.count;
    mesh.visible = u.count > 0;
    if (u.to >= 0) sendRange(mesh, u.from, u.to + 1);
  }

  /** Клик попал в объект: точка у его основания (локальные координаты). */
  function propBase(mesh, instanceId) {
    const p = mesh.userData.props?.[mesh.userData.slots[instanceId]];
    return p ? new THREE.Vector3(p.x - ax, p.y - ay, p.z - az) : null;
  }

  return { propMeshes, frustum, buildProps, propBase, modelQueue, cullProps };
}
