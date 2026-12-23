// Камера и взгляд: обзор, 3-е и 1-е лицо, поворот мышью, захват мыши, размер холста.

import * as THREE from 'three';
import { CAMERA_OFFSET } from './scene-stage.js';

const EYE_HEIGHT = 1.8;

export function createCamera(stage) {
  const { camera, controls, player, world, tween, ease, topY, now, renderer, onStrike, onCast, container, state } = stage;

  let followDist = 4.5;
  let lastLookMove = 0;

  function placeOverviewCamera() {
    // На узком экране отодвигаем камеру, чтобы все манекены были в кадре.
    const k = Math.min(2, Math.max(0.85, 1.35 / camera.aspect));
    camera.position.copy(controls.target).add(CAMERA_OFFSET.clone().multiplyScalar(k));
    camera.lookAt(controls.target);
  }

  function setView(mode) {
    state.view = ['overview', 'third', 'first'].includes(mode) ? mode : 'overview';
    controls.enabled = state.view === 'overview';
    for (const m of player.rig.body) m.visible = state.view !== 'first';
    // В долине обзор всегда над магом: он мог уйти далеко от полигона.
    if (world && state.view === 'overview') controls.target.copy(player.group.position);
    if (state.view === 'overview') placeOverviewCamera();
    else updateCamera(1, true);
  }

  /** Плавно повернуть мага (и камеру за ним) к точке. */
  function turnTo(pos) {
    const d = pos.clone().sub(player.group.position);
    if (d.lengthSq() < 0.01) return;
    const from = state.yaw;
    let to = Math.atan2(-d.x, -d.z);
    // Кратчайший поворот, без оборота через спину.
    to = from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
    tween(0.2, (k) => (state.yaw = from + (to - from) * ease(k)));
  }

  const lookDir = () =>
    new THREE.Vector3(-Math.sin(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch), -Math.cos(state.yaw) * Math.cos(state.pitch));

  function updateCamera(dt, snap = false) {
    const dir = lookDir();
    const pos = player.group.position;
    if (state.view === 'first') {
      camera.position.copy(pos).add(new THREE.Vector3(0, EYE_HEIGHT, 0)).addScaledVector(dir, 0.12);
    } else {
      const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
      const want = pos.clone().add(new THREE.Vector3(0, 2.3, 0)).addScaledVector(right, 0.8).addScaledVector(dir, -followDist);
      want.y = Math.max(topY(want.x, want.z) + 0.5, want.y); // камера не уходит под склон
      camera.position.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 10));
    }
    camera.lookAt(camera.position.clone().add(dir));
  }

  function look(dx, dy, k) {
    if (state.view === 'overview') return;
    state.yaw -= dx * k;
    state.pitch = THREE.MathUtils.clamp(state.pitch - dy * k * 0.8, -1.2, 1.1);
    lastLookMove = now();
  }

  /** Взгляд только что двигали — прицел расходится. */
  const lookedAt = (t) => t - lastLookMove < 0.12;

  // Перетаскивание мышью — поворот взгляда (короткий клик по-прежнему выбирает цель).
  let dragFrom = null;
  // Свободный взгляд (полный экран): мышь без нажатия крутит камеру. С захватом мыши курсор
  // не упирается в край экрана; если браузер захват запретил — работает по обычным движениям мыши.
  let freeLook = false;
  const locked = () => document.pointerLockElement === renderer.domElement;
  const aiming = () => freeLook || locked();
  renderer.domElement.addEventListener('pointerdown', (ev) => {
    if (aiming()) {
      if (freeLook && !locked()) lockPointer();
      // Полный экран: ЛКМ — удар, ПКМ — заклинание.
      if (ev.button === 0) onStrike?.();
      if (ev.button === 2) onCast?.();
      return;
    }
    if (state.view === 'overview') return;
    dragFrom = [ev.clientX, ev.clientY];
    renderer.domElement.setPointerCapture(ev.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', (ev) => {
    if (aiming()) return look(ev.movementX, ev.movementY, 0.0024);
    if (!dragFrom) return;
    look(ev.clientX - dragFrom[0], ev.clientY - dragFrom[1], 0.005);
    dragFrom = [ev.clientX, ev.clientY];
  });
  renderer.domElement.addEventListener('pointerup', () => (dragFrom = null));
  renderer.domElement.addEventListener('contextmenu', (ev) => ev.preventDefault());
  renderer.domElement.addEventListener('wheel', (ev) => {
    if (state.view !== 'third') return;
    ev.preventDefault();
    followDist = THREE.MathUtils.clamp(followDist + ev.deltaY * 0.005, 2.5, 9);
  }, { passive: false });

  /** Захват мыши: курсор пропадает, мышь двигает только камеру, прицел — в центре экрана. */
  function lockPointer() {
    if (state.view === 'overview') setView('third');
    try {
      renderer.domElement.requestPointerLock()?.catch?.(() => {});
    } catch {
      /* браузер отказал — остаётся перетаскивание */
    }
  }
  function unlockPointer() {
    if (locked()) document.exitPointerLock();
  }
  function setFreeLook(on) {
    freeLook = on;
    if (on) lockPointer();
    else unlockPointer();
  }

  const v = new THREE.Vector3();
  // Размер холста запоминаем в resize(): getBoundingClientRect в каждом project() — это пересчёт
  // раскладки страницы десятки раз за кадр.
  const view2d = { width: 1, height: 1 };
  function project(pos) {
    v.copy(pos).project(camera);
    return [(v.x * 0.5 + 0.5) * view2d.width, (-v.y * 0.5 + 0.5) * view2d.height, v.z < 1];
  }

  function resize() {
    const r = container.getBoundingClientRect();
    view2d.width = r.width;
    view2d.height = r.height;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height);
    camera.updateProjectionMatrix();
    if (state.view === 'overview') placeOverviewCamera();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  return { project, updateCamera, turnTo, placeOverviewCamera, lookDir, lookedAt, setView, setFreeLook };
}
