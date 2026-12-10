// Враги долины на экране: один InstancedMesh на вид врага (волки, разбойники, маг, болотники) —
// столько вызовов отрисовки, сколько видов, сколько бы врагов ни было. Фигуры — из data/combat.json
// (parts, как у объектов в props.json). ИИ и здоровье — src/world/enemies.ts; здесь только картинка.
//
// У каждого врага есть «сущность» песочницы (как у манекена): group — невидимый Object3D, его
// позицию и поворот читают прицел, подписи и эффекты заклинаний; mat.color — оттенок (вспышки от
// попаданий). Каждый кадр отсюда пишется матрица и цвет экземпляра — без новых объектов.

import * as THREE from 'three';
import { partsGeometry, UNIT_GEOMETRY, vertexColorMaterial } from './models.js';

/** Насколько глубоко прячется болотник под водой, пока не вынырнет (м). */
const LURK_DEPTH = 1.6;

/**
 * combat — бой (src/world/combat.ts), groundAt(x, z) — высота земли в координатах сцены,
 * ax/az — сдвиг сцены относительно области, far — дальше этого от камеры (м) враг не виден (туман):
 * вид, у которого все враги дальше, не рисуется вовсе. Возвращает { group, entities, meshes, entityOf, update }.
 */
export function createEnemyView(combat, { ax, az, groundAt, far }) {
  const group = new THREE.Group();
  group.name = 'enemies';
  const material = vertexColorMaterial();
  const units = {};
  const unit = (shape) => (units[shape] ??= UNIT_GEOMETRY[shape]());
  const byKind = new Map();
  for (const e of combat.enemies.list) {
    if (!byKind.has(e.type.id)) byKind.set(e.type.id, []);
    byKind.get(e.type.id).push(e);
  }

  const entities = [];
  const meshes = [];
  for (const [kindId, list] of byKind) {
    const kind = list[0].type;
    const mesh = new THREE.InstancedMesh(partsGeometry(kind.parts, unit), material, list.length);
    mesh.name = `enemies:${kindId}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // экземпляры бегают по всей долине — общая сфера бесполезна
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const ents = list.map((core, i) => {
      const e = {
        core,
        mesh,
        index: i,
        group: new THREE.Object3D(),
        mat: { color: new THREE.Color(1, 1, 1) },
        dead: 0, // 0..1 — насколько повален
        wind: 0, // 0..1 — насколько замахнулся
      };
      e.group.rotation.order = 'YXZ';
      return e;
    });
    mesh.setColorAt(0, new THREE.Color(1, 1, 1)); // создаёт instanceColor
    mesh.userData.entities = ents;
    entities.push(...ents);
    meshes.push(mesh);
    group.add(mesh);
  }
  for (const g of Object.values(units)) g.dispose();

  const corpse = combat.data.ai.corpse;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  /** Сдвинуть «сущность» туда, где враг в мире (прицел и эффекты смотрят на group). */
  function sync(e) {
    const c = e.core;
    const x = c.x - ax;
    const z = c.z - az;
    let y = groundAt(x, z);
    if (!c.surfaced) y -= LURK_DEPTH;
    e.group.position.set(x, y, z);
    e.group.rotation.y = c.yaw;
  }

  function update(t, dt, cameraPos) {
    for (const m of meshes) {
      const ents = m.userData.entities;
      let near = false;
      for (let i = 0; i < ents.length; i++) {
        const e = ents[i];
        const c = e.core;
        sync(e);
        const isDead = c.mode === 'dead';
        e.dead += ((isDead ? 1 : 0) - e.dead) * Math.min(1, dt * 6);
        // Повален — лежит corpse секунд, потом пропадает до возрождения лагеря.
        if (isDead && t - c.deadAt > corpse) {
          m.setMatrixAt(i, hidden);
          continue;
        }
        e.group.rotation.x = -e.dead * Math.PI / 2;
        // Замах — враг приседает и наклоняется вперёд: видно, что сейчас ударит.
        e.wind += ((c.mode === 'windup' ? 1 : 0) - e.wind) * Math.min(1, dt * 10);
        e.group.scale.set(1, 1 - e.wind * 0.1, 1);
        if (!isDead) e.group.rotation.x = -e.wind * 0.2;
        e.group.updateMatrix();
        m.setMatrixAt(i, e.group.matrix);
        m.setColorAt(i, e.mat.color);
        near ||= e.group.position.distanceToSquared(cameraPos) < far * far;
      }
      // Все враги вида за туманом — меш не рисуется (и в тень тоже): лагеря далеко друг от друга.
      m.visible = near;
      if (!near) continue;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }

  return {
    group,
    entities,
    meshes,
    /** Клик по врагу: меш и номер экземпляра → его сущность. */
    entityOf(mesh, instanceId) {
      return mesh.userData.entities?.[instanceId] ?? null;
    },
    sync,
    update,
  };
}
