// Как маг ходит: WASD, шаг по рельефу (правила — src/world/walk.ts), прыжок, рывок, блок, отбрасывание, перенос.

import * as THREE from 'three';

/** Скорость шага на полигоне, м/с; в долине — data/terrain.json. */
const WALK_SPEED = 5;

export const WORLD_EDGE = 35;

export function createMovement(stage) {
  const {
    areaOf, player, pose, camera, controls, world, combat, defense, warrior, now, tween, ease, particles, above, state,
  } = stage;

  /** Отбросить мага на meters от точки области (fx, fz) — полуметровыми шагами по правилам шага. */
  function knockHero(fx, fz, meters) {
    const [px, pz] = areaOf(player.group.position);
    const d = Math.hypot(px - fx, pz - fz) || 1;
    const dir = new THREE.Vector3(((px - fx) / d) * Math.sign(meters), 0, ((pz - fz) / d) * Math.sign(meters));
    for (let i = 0; i < Math.round(Math.abs(meters) / 0.5); i++) walkOnTerrain(dir.clone().multiplyScalar(0.5));
  }
  const keys = new Set();

  /** Ходьба. От лица — относительно взгляда; в обзоре — относительно камеры, маг поворачивается по ходу. */
  function updateMovement(dt) {
    const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const moving = !state.castingNow && stage.heroAlive() && (fwd || side);
    pose.walk += ((moving ? 1 : 0) - pose.walk) * Math.min(1, dt * 10);
    if (!moving) return;
    const base = state.view === 'overview' ? Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) : state.yaw;
    const move = new THREE.Vector3(-Math.sin(base) * fwd + Math.cos(base) * side, 0, -Math.cos(base) * fwd - Math.sin(base) * side).normalize();
    const speed = world?.params.walkSpeed ?? WALK_SPEED; // в долине — из data/terrain.json
    // Замедлен, опутан, ускорен — combat.json → states.
    // Броня и поднятый блок — warrior.json (defense.moveMul).
    const status = (combat ? combat.hero.status.move : 1) * (defense ? defense.moveMul() : 1);
    const step = move.clone().multiplyScalar(speed * dt * (state.striking ? 0.4 : 1) * status);
    if (world) walkOnTerrain(step);
    else {
      const p = player.group.position.add(step);
      p.x = THREE.MathUtils.clamp(p.x, -WORLD_EDGE, WORLD_EDGE);
      p.z = THREE.MathUtils.clamp(p.z, -WORLD_EDGE, WORLD_EDGE);
    }
    pose.walkPhase += dt * 9;
    if (state.view === 'overview' && !state.striking) {
      const to = Math.atan2(-move.x, -move.z);
      state.yaw += Math.atan2(Math.sin(to - state.yaw), Math.cos(to - state.yaw)) * Math.min(1, dt * 12);
    }
  }

  /**
   * Шаг по рельефу: не круче walkableSlope вверх, не глубже wadeDepth, не за край области; в прыжке —
   * уступ до jump.height, у лозы и груды камней — вверх по любой крутизне (правила — world.canStep,
   * src/world/walk.ts). Если прямо нельзя, маг скользит вдоль препятствия по одной из осей.
   */
  function walkOnTerrain(step) {
    const from = player.group.position.clone();
    const tries = [step, new THREE.Vector3(step.x, 0, 0), new THREE.Vector3(0, 0, step.z)];
    const ok = tries.map((s) => from.clone().add(s)).find((to) => world.canStep(from, to, airborne));
    if (ok) moveTo(ok);
  }

  // ---------- рывок и блок (выносливость — src/world/defense.ts, числа — data/warrior.json) ----------
  /**
   * Рывок по WASD (без направления — назад): distance м за time с по правилам шага. Пока длится
   * неуязвимость (dodge.invuln), удары по магу проходят мимо. Возвращает '' или почему нельзя.
   */
  function dodge() {
    if (!defense || !warrior) return '';
    const params = warrior.dodge;
    const blocked = stage.heroBlocked();
    if (blocked) return blocked;
    if (state.castingNow) return 'Маг колдует';
    const r = defense.dodge(now());
    if (!r.ok) return r.why;
    const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const base = state.view === 'overview' && (fwd || side) ? Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) : state.yaw;
    const f = fwd || side ? fwd : -1;
    const dir = new THREE.Vector3(-Math.sin(base) * f + Math.cos(base) * side, 0, -Math.cos(base) * f - Math.sin(base) * side).normalize();
    let done = 0;
    tween(params.time, (k) => {
      const want = params.distance * ease(k);
      const step = dir.clone().multiplyScalar(want - done);
      done = want;
      if (world) walkOnTerrain(step);
      else {
        const p = player.group.position.add(step);
        p.x = THREE.MathUtils.clamp(p.x, -WORLD_EDGE, WORLD_EDGE);
        p.z = THREE.MathUtils.clamp(p.z, -WORLD_EDGE, WORLD_EDGE);
      }
    });
    particles(above(player.group.position, 0.2), 0xd8dde6, { n: 16, speed: 2, up: 0.5, spread: 1, life: 0.5, size: 0.12 });
    return '';
  }
  /** Поднять или опустить блок (держать клавишу). Оглушённый и мёртвый не держит. */
  function setBlock(on) {
    if (!defense) return;
    if (on && !stage.heroBlocked() && !state.castingNow && !state.striking) defense.blockUp(now());
    else if (!on) defense.blockDown(now());
  }

  // ---------- прыжок (только в долине; высота и падение — data/terrain.json → jump) ----------
  /** В воздухе: высота ног (м) и скорость вверх (м/с). */
  let airborne = false;
  let airY = 0;
  let airV = 0;
  function jump() {
    if (!world || airborne || state.castingNow || !stage.heroAlive()) return;
    const { height, gravity } = world.params.jump;
    airborne = true;
    airY = player.group.position.y;
    airV = Math.sqrt(2 * gravity * height);
  }
  function updateJump(dt) {
    if (!airborne) return;
    // Точная парабола при любом dt: средняя скорость за кадр — так высота прыжка ровно jump.height.
    const g = world.params.jump.gravity;
    airY += (airV - (g * dt) / 2) * dt;
    airV -= g * dt;
    const p = player.group.position;
    const ground = world.groundAt(p.x, p.z);
    if (airY <= ground && airV < 0) {
      airborne = false;
      p.y = ground;
    } else p.y = Math.max(ground, airY);
  }

  /** Поставить мага в точку на земле (в прыжке — не ниже его высоты). В обзоре камера едет вместе с ним. */
  function moveTo(pos) {
    const p = player.group.position;
    const groundY = world ? world.groundAt(pos.x, pos.z) : 0;
    const next = new THREE.Vector3(pos.x, airborne ? Math.max(groundY, airY) : groundY, pos.z);
    const delta = next.clone().sub(p);
    p.copy(next);
    if (state.view === 'overview') {
      controls.target.add(delta);
      camera.position.add(delta);
    }
  }

  /** Перенести мага в точку: прыжок, если был, обрывается. */
  function landAt(pos) {
    airborne = false;
    moveTo(pos);
  }

  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  addEventListener('keydown', (ev) => {
    if (ev.target instanceof HTMLInputElement || !MOVE_KEYS.includes(ev.code)) return;
    ev.preventDefault();
    keys.add(ev.code);
  });
  addEventListener('keyup', (ev) => keys.delete(ev.code));
  addEventListener('blur', () => keys.clear());

  return { knockHero, moveTo, landAt, updateMovement, updateJump, jump, dodge, setBlock };
}
