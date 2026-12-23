// Цель заклинания и удара: клик по сущности, объекту или земле, автонаводка от лица, полёт «Вперёд».

import * as THREE from 'three';

// «Вперёд»: дальность полёта и насколько близко к линии прицела должен стоять манекен.
const FORWARD_RANGE = 30;

const FORWARD_HIT_RADIUS = 0.8;

// Автонаводка в режимах от лица: манекен ближе всех к прицелу в пределах угла.
const AUTO_LOCK_ANGLE = 0.35;

export function createAim(stage) {
  const {
    scene, dummies, onSelect, renderer, camera, entities, world, ground, canHit, onGround, player, foes, above, chest,
    topY, crosshair, state,
  } = stage;

  const marker = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 40), new THREE.MeshBasicMaterial({ color: 0xf0b85a, side: THREE.DoubleSide }));
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.05;
  scene.add(marker);
  const pointMarker = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.4, 24), new THREE.MeshBasicMaterial({ color: 0xf0b85a, side: THREE.DoubleSide }));
  pointMarker.rotation.x = -Math.PI / 2;
  pointMarker.position.y = 0.05;
  pointMarker.visible = false;
  scene.add(pointMarker);
  state.selected = dummies[0];

  function select(e) {
    state.selected = e;
    state.point = null;
    pointMarker.visible = false;
    onSelect?.(e);
  }

  /** Кольца под выбранной целью и на выбранной точке земли. */
  function updateMarkers(t) {
    marker.position.copy(state.selected.group.position).setY(state.selected.group.position.y + 0.05);
    marker.visible = !state.point;
    marker.rotation.z = t;
    pointMarker.scale.setScalar(1 + Math.sin(t * 4) * 0.1);
  }

  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (ev) => (downAt = [ev.clientX, ev.clientY]));
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    // Проверяем только то, во что можно кликнуть: сущности, видимые объекты и землю. Раньше луч
    // проходил по всей сцене, включая полмиллиона треугольников рельефа, — клик подвисал.
    const targets = [
      ...entities.flatMap((e) => (e.kind === 'enemy' || (e.kind === 'animal' && !e.group.visible) ? [] : e.patch ? [e.group, e.patch] : [e.group])),
      ...(world ? [...world.pickableProps(), ...world.enemyView.meshes] : [ground]),
    ];
    // Враги бегают: общая сфера их меша устаревает — пусть луч пересчитает её (врагов единицы).
    if (world) for (const m of world.enemyView.meshes) m.boundingSphere = null;
    let hit = ray.intersectObjects(targets, true)[0] ?? null;
    const foe = hit?.object?.userData.entities ? world.enemyView.entityOf(hit.object, hit.instanceId) : null;
    if (foe) {
      if (canHit(foe)) select(foe);
      return;
    }
    if (world) {
      const p = world.rayGround(ray.ray.origin, ray.ray.direction, camera.far);
      const d = p ? p.distanceTo(ray.ray.origin) : Infinity;
      if (d < (hit?.distance ?? Infinity)) hit = { object: null, point: p, onGround: true };
    }
    if (!hit) return;
    if (hit.object?.userData.entity?.kind === 'dummy') select(hit.object.userData.entity);
    else if (hit.object?.userData.entity?.kind === 'animal') {
      if (canHit(hit.object.userData.entity)) select(hit.object.userData.entity);
    }
    else if (hit.onGround || (ground && hit.object === ground) || hit.object?.userData.props) {
      // Клик по дереву или дому — точка у его основания: заклинание попадёт в сам объект.
      state.point = (hit.object?.userData.props && world.propBase(hit.object, hit.instanceId)) || onGround(hit.point);
      pointMarker.position.set(state.point.x, state.point.y + 0.05, state.point.z);
      pointMarker.visible = true;
      onSelect?.(null, state.point);
    }
  });
  /** Выбранный враг пал — цель переходит на ближайшего живого (в 40 м), иначе на манекен. */
  function autoLockOff() {
    const p = player.group.position;
    let best = null;
    let bestDist = 40;
    for (const d of foes) {
      if (!canHit(d)) continue;
      const dist = d.group.position.distanceTo(p);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    select(best ?? dummies[0]);
  }

  // ---------- прицеливание ----------
  /** Направление взгляда: в обзоре — куда повёрнут маг (по горизонтали), от лица — куда смотрит камера. */
  const aimDir = () => (state.view === 'overview' ? new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw)) : stage.lookDir());

  /** Линия «Вперёд»: первый манекен рядом с линией взгляда или точка в конце полёта. */
  function forwardShot() {
    const origin = above(player.group.position, 1.4);
    const dir = aimDir();
    let hit = null;
    let best = FORWARD_RANGE;
    for (const d of foes) {
      if (!canHit(d)) continue;
      const v = chest(d.group.position).sub(origin);
      const t = v.dot(dir);
      if (t <= 0 || t >= best) continue;
      if (v.addScaledVector(dir, -t).length() < FORWARD_HIT_RADIUS) {
        hit = d;
        best = t;
      }
    }
    let len = best;
    if (!world) {
      if (dir.y < -0.01) len = Math.min(len, origin.y / -dir.y); // упирается в землю
    } else {
      // Рельеф: идём по лучу шагами по полметра, пока не уткнёмся в склон, воду, ствол или стену.
      for (let s = 0.5; s < len; s += 0.5) {
        const p = origin.clone().addScaledVector(dir, s);
        if (p.y <= topY(p.x, p.z) || world.blocksShot(p)) {
          len = s;
          if (hit && s < best) hit = null; // склон закрыл цель
          break;
        }
      }
    }
    return { hit, end: origin.clone().addScaledVector(dir, len) };
  }

  /** Автонаводка от лица: манекен ближе всех к прицелу становится целью «Врага». */
  function autoLock() {
    if (state.view === 'overview' || state.point) return;
    const origin = above(player.group.position, 1.4);
    const dir = aimDir();
    let best = null;
    let bestAngle = AUTO_LOCK_ANGLE;
    for (const d of foes) {
      if (!canHit(d)) continue;
      const v = chest(d.group.position).sub(origin);
      if (v.length() > 40) continue;
      const a = dir.angleTo(v);
      if (a < bestAngle) {
        bestAngle = a;
        best = d;
      }
    }
    if (best && best !== state.selected) select(best);
    crosshair?.classList.toggle('on-target', !!best);
  }

  function pulseCrosshair() {
    if (!crosshair) return;
    crosshair.classList.remove('pulse');
    void crosshair.offsetWidth; // перезапуск CSS-анимации
    crosshair.classList.add('pulse');
  }

  return { autoLockOff, forwardShot, pulseCrosshair, updateMarkers, autoLock, select };
}
