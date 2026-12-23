// 3D-сцена песочницы: собирает части scene-*.js, крутит цикл кадра и отдаёт управление app.js.
// Визуал собирается из CastResult.visual: цвет — от энергии, геометрия — от формы, движение — от действия.
//
// Где что искать:
//   scene-stage.js        рисовальщик, свет, земля полигона; общий объект stage и его state
//   scene-entities.js     маг, манекены, враги, существа; подписи и состояния (setState)
//   scene-aim.js          выбор цели, автонаводка · scene-camera.js — камера и взгляд · scene-move.js — ходьба, прыжок, рывок
//   scene-cast.js         заклинание целиком (playCast) · scene-casting.js — анимация каста
//   scene-forms.js        полёт, движение цели, сбой (playForm, playMotion, playBackfire)
//   scene-cast-special.js развеять, воскресить, остановить время, призвать, переместить · scene-summons.js — существа
//   scene-strike.js       удар оружием (slashTrail, arrowTrail) · scene-gear.js — оружие, гримуар, поза
//   scene-combat.js       события боя, здоровье, добыча · scene-effects.js — частицы, вспышки, всплывающий текст
//   scene-look.js         цвета и подписи · scene-perf.js — счётчик ?stats

import * as THREE from 'three';
import { showStats } from './scene-perf.js';
import { DEFAULT_PITCH } from './scene-stage.js';
import { createStage } from './scene-stage.js';
import { createEffects } from './scene-effects.js';
import { createEntities } from './scene-entities.js';
import { createGear } from './scene-gear.js';
import { createAim } from './scene-aim.js';
import { createCamera } from './scene-camera.js';
import { createMovement } from './scene-move.js';
import { createForms } from './scene-forms.js';
import { createSummons } from './scene-summons.js';
import { createCombatView } from './scene-combat.js';
import { createStrike } from './scene-strike.js';
import { createCasting } from './scene-casting.js';
import { createSpecialCasts } from './scene-cast-special.js';
import { createCast } from './scene-cast.js';

/**
 * @param world долина из valley.js (loadValley) или null — тогда серый полигон на плоской земле.
 *   В долине полигон с манекенами стоит на ровной тренировочной площадке (её высота = 0),
 *   а маг может уйти в любую точку области: ходьба по рельефу, заклинания берут метки земли.
 */
export function createScene(container, labelsEl, { onSelect, onStrike, onCast, onCombat, tagLabel = (t) => t, crosshair, world = null, defense = null, warrior = null, summonRules = { limit: 3 } }) {
  const stage = createStage({
    container, labelsEl, onSelect, onStrike, onCast, onCombat, tagLabel, crosshair, world, defense, warrior, summonRules,
  });
  // Порядок важен: часть берёт из stage то, что создано до неё.
  for (const create of [
    createEffects, createEntities, createGear, createAim, createCamera, createMovement, createForms, createSummons,
    createCombatView, createStrike, createCasting, createSpecialCasts, createCast,
  ]) Object.assign(stage, create(stage));

  const {
    handleAllies, allies, combat, wild, entities, setHp, scene, controls, placeOverviewCamera, resetPose, now, renderer,
    updateTweens, updateMarkers, updateMovement, updateJump, player, applyPoses, updateCamera, autoLock, lookedAt, pose,
    updateBlade, rage, heroBlocked, moveSun, handleCombat, areaOf, decoys, camera, handleWild, updateAllies, project,
    updateEntityLabels, updateFloats, playCast, playStrike, setWeapon, setEnchant, select, setView, setFreeLook,
    enchantLeft, dummies, respawnHero, jump, dodge, setBlock, landAt, state,
  } = stage;

  function reset() {
    handleAllies(allies.clear());
    combat?.reset();
    wild?.fauna.reset();
    wild?.loot?.reset();
    for (const e of entities) {
      if (e.kind === 'enemy' || e.kind === 'animal') {
        e.mat.color.copy(e.baseColor);
        continue; // место и здоровье врага — у боя, существа — у ядра (ниже)
      }
      e.group.position.copy(e.home);
      e.group.rotation.set(0, 0, 0);
      e.group.scale.setScalar(1);
      e.mat.color.copy(e.baseColor);
      e.states.clear();
      if (e.patch) e.patch.material.color.copy(e.surfaceBase);
      setHp(e, e.maxHp);
    }
    scene.children.filter((o) => o.userData.mushroom).forEach((o) => scene.remove(o));
    world?.resetMagic();
    if (world && state.view === 'overview') {
      controls.target.set(0, 0, 0.5);
      placeOverviewCamera();
    }
    state.yaw = 0;
    state.pitch = DEFAULT_PITCH;
    resetPose();
  }
  let lastFrame = now();

  renderer.setAnimationLoop(() => {
    const t = now();
    updateTweens(t);
    updateMarkers(t);

    const dt = Math.min(0.05, t - lastFrame);
    lastFrame = t;
    updateMovement(dt);
    updateJump(dt);
    player.group.rotation.y = state.yaw;
    applyPoses();
    if (state.view === 'overview') controls.update();
    else updateCamera(dt);
    autoLock();
    crosshair?.classList.toggle('moving', lookedAt(t) || pose.walk > 0.5);
    updateBlade(t);
    rage?.update(t, dt);
    // Блок: оглушили — опускается сам; поза догоняет за ~0,1 с.
    if (defense?.blocking() && heroBlocked()) defense.blockDown(t);
    pose.block += ((defense?.blocking() ? 1 : 0) - pose.block) * Math.min(1, dt * 14);
    if (world) {
      moveSun(player.group.position, t);
      // Бой: враги думают и ходят, огонь жжёт, маг получает удары — до отрисовки, чтобы враги стояли где надо.
      // Куда смотрит маг — для блока спереди (src/world/defense.ts).
      if (combat) handleCombat(combat.update(t, dt, ...areaOf(player.group.position), -Math.sin(state.yaw), -Math.cos(state.yaw), decoys));
      world.update(camera, player.group.position, t);
      if (wild) handleWild(wild.drain());
    }
    if (allies.list.length) updateAllies(t, dt);
    renderer.render(scene, camera);
    world?.updateLabels(project, player.group.position);

    updateEntityLabels(t);
    updateFloats(t);

    // Мини-карта и «Под ногами» (app.js) — только когда маг сдвинулся, повернулся или магия изменила мир.
    const pos = player.group.position;
    const worldVersion = world ? world.magic.version : 0;
    if (onMove && (pos.x !== lastPos.x || pos.z !== lastPos.z || state.yaw !== lastYaw || worldVersion !== lastWorld)) {
      lastPos.copy(pos);
      lastYaw = state.yaw;
      lastWorld = worldVersion;
      onMove();
    }
  });
  let onMove = null;
  let lastWorld = -1;
  const lastPos = new THREE.Vector3(NaN, 0, 0);
  let lastYaw = NaN;
  if (new URLSearchParams(location.search).has('stats')) showStats(renderer, scene, camera, container, world);

  return {
    playCast,
    playStrike,
    setWeapon,
    setEnchant,
    reset,
    select,
    setView,
    setFreeLook,
    get view() { return state.view; },
    get selected() { return state.selected; },
    get point() { return state.point; },
    get enchantLeft() { return enchantLeft(); },
    /** Ярость воина: сила усиления (warrior.json → inner) или 0 — погасить. */
    setRage(power) {
      rage?.set(power);
    },
    dummies,
    world,
    /** Бой долины (или null на полигоне): герой, враги. */
    combat,
    /** Маг занят: идёт каст или удар. */
    get busy() { return state.castingNow || state.striking; },
    /** Почему маг сейчас не может колдовать и бить ('' — может). */
    heroBlocked,
    /** После экрана смерти: маг у последней значимой точки. Возвращает точку области. */
    respawnHero,
    /** Прыжок (Пробел в долине). На полигоне ничего не делает. */
    jump,
    /** Рывок (warrior.json → dodge): '' или почему нельзя. */
    dodge,
    /** Блок оружием: держать — true, отпустить — false. */
    setBlock,
    /** Перенести мага в точку (мини-карта, «Перейти к…»). Только в долине. */
    teleport(pos) {
      if (!world || state.castingNow || state.striking) return;
      landAt(pos);
      if (state.view !== 'overview') updateCamera(1, true);
    },
    get playerPos() { return player.group.position; },
    get yaw() { return state.yaw; },
    /** fn() — после кадра, в котором маг сдвинулся или повернулся (мини-карта, «Под ногами»). */
    onMove(fn) {
      onMove = fn;
      lastYaw = NaN; // первый вызов — сразу в ближайшем кадре
    },
    /** Что под ногами мага: поверхность, её метки, высота над уровнем площадки, глубина воды. */
    groundInfo() {
      if (!world) return null;
      const p = player.group.position;
      const w = world.waterLevelAt(p.x, p.z);
      return {
        surface: world.surfaceAt(p.x, p.z),
        // Магия меняет место: «Лес — горит», лёд на реке. tags — метки места с учётом состояния.
        state: world.stateAt(p.x, p.z),
        tags: world.tagsAt(p.x, p.z),
        height: p.y,
        depth: w === null ? 0 : Math.max(0, w - p.y),
      };
    },
  };
}
