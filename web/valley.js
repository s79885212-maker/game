// Долина в песочнице: рельеф из data/area.json + data/terrain.json (тот же генератор, что и npm run terrain), вода, объекты,
// точки интереса, враги и существа. Этот файл загружает её (loadValley), собирает из частей и крутит каждый кадр.
// Магия меняет мир по data/effects.json (src/world/effects.ts): лес горит, река замерзает, заросли сгорают — ходьба, попадания
// и объекты это видят; как это выглядит — valley-magic.js. Сколько рисовать — data/render.json.
//
// Где что искать:
//   valley-load.js — чтение и проверка данных · valley-world.js — координаты, объекты, где можно стоять, попадания
//   valley-ground.js — земля и вода · valley-props.js — деревья, камни, дома · valley-nature.js — тропинки и трава
//   valley-daylight.js — часы, солнце, луна, туман, огни · valley-sky.js — небо
//   valley-points.js — маркеры и подписи · valley-minimap.js — мини-карта · valley-life.js — враги, существа, добыча
//
// Скорость (подробнее — docs/world/performance.md): земля и вода — квадраты с уровнями подробности, объекты — секторами,
// мелочь пропадает вдали, точки интереса склеены. Клик ищет землю по карте высот, а не по треугольникам.

import * as THREE from 'three';
import { heightAt, waterAt } from './world/terrain.js';
import { createMagicView } from './valley-magic.js';
import { windTime } from './models.js';
import { loadValleyData } from './valley-load.js';
import { createValleyWorld } from './valley-world.js';
import { createGround } from './valley-ground.js';
import { createProps } from './valley-props.js';
import { createPoints } from './valley-points.js';
import { createMinimap } from './valley-minimap.js';
import { createDay } from './valley-daylight.js';
import { createLife } from './valley-life.js';

/**
 * Загружает данные, проверяет их и строит долину.
 * react(a, b) — реакции между метками (findReactions ядра), reactionIds — id реакций для проверки effects.json.
 * enemySpell(chain) — заклинание врага-мага (ядро: cast → enemySpellFrom), pool() — его запас энергии (createCaster).
 */
export async function loadValley(base, { react, reactionIds, enemySpell, pool, defense, guard }) {
  const { combat, ...data } = await loadValleyData(base, reactionIds);
  return createValley({ ...data, react, combatSetup: { data: combat, enemySpell, pool, defense, guard } });
}

function createValley(options) {
  const valley = createValleyWorld(options);
  // Порядок важен: часть берёт из valley то, что создано до неё.
  for (const create of [createGround, createProps, createPoints, createMinimap, createDay, createLife]) Object.assign(valley, create(valley));

  const {
    magic, ax, az, ay, t, kindTop, kindOf, render, ground, water, buildProps, natureView, enemyView, creatureView,
    lootView, area, params, standY, combat, wild, toArea, toLocal, standNear, waterLevelAt, topAt, surfaceOf, canStep,
    castAt, strikeAt, blocksShot, propBase, rayGround, modelQueue, propMeshes, updateLife, cullProps, updateLabels,
    attachMinimap, buildPois, pointPos, daylight,
  } = valley;

  const magicView = createMagicView(magic, {
    ax,
    az,
    ay,
    topAt: (x, z) => Math.max(heightAt(t, x, z), waterAt(t, x, z) ?? -Infinity),
    propTop: (p) => (kindTop.get(kindOf(p)?.id ?? p.kind) ?? 1) * p.scale,
    quality: render.magic,
  });

  // Всё, что рисует долина, — одной группой.
  const group = new THREE.Group();
  group.add(ground.mesh);
  if (water) group.add(water.mesh);
  group.add(buildProps());
  group.add(natureView.group, magicView.group, enemyView.group);
  if (creatureView) group.add(creatureView.group);
  if (lootView) group.add(lootView.group);
  let lastUpdate = 0;

  return {
    area,
    params,
    render,
    magic,
    /** Где стоит герой: земля, а на льду и корнях над водой — гладь. */
    groundAt: standY,
    /** Бой (src/world/combat.ts) и враги на экране (valley-enemies.js). Координаты боя — области. */
    combat,
    enemyView,
    /** Существа на экране (valley-creatures.js) или null, если нет data/creatures.json или моделей. */
    creatureView,
    wild,
    /** Общие часы, солнце, луна и небо (valley-daylight.js) или null, если нет data/daycycle.json. */
    daylight,
    /** Точка сцены → координаты области ([x, z]) и обратно (Vector3 на нулевой высоте). */
    toArea,
    toLocal,
    standNear,
    waterLevelAt,
    topAt,
    surfaceAt: surfaceOf,
    /** Состояние места от магии (горит, лёд…) или null; метки места с учётом состояния. */
    stateAt: (x, z) => magic.stateAt(x + ax, z + az),
    tagsAt: (x, z) => magic.tagsAt(x + ax, z + az),
    canStep,
    castAt,
    strikeAt,
    blocksShot,
    propBase,
    rayGround,
    /** Сколько подробных моделей ещё грузится (для замеров и проверок). */
    modelsLeft: () => modelQueue.left(),
    /** Объекты, по которым можно кликнуть (виды, у которых сейчас что-то в кадре). */
    pickableProps: () => propMeshes.filter((m) => m.visible),
    /** Каждый кадр, до отрисовки: время мира, подробность земли и воды, какие объекты рисовать. t — секунды. */
    update(camera, playerPos, t) {
      const dt = Math.min(0.1, t - lastUpdate);
      lastUpdate = t;
      magic.tick(t);
      magicView.update(t, dt);
      windTime.value = t; // ветер в листве и траве
      updateLife(t, dt, camera, playerPos);
      ground.update(camera.position);
      water?.update(camera.position);
      water?.view.update(t, camera.position, playerPos, (waterLevelAt(playerPos.x, playerPos.z) ?? -Infinity) - playerPos.y);
      natureView.update(camera);
      cullProps(camera, playerPos);
    },
    /** Мир как был: огонь погас, лёд растаял, заросли на месте. */
    resetMagic: () => magic.reset(),
    updateLabels,
    attachMinimap,
    /** Добавить долину в сцену; подписи точек — в labelsEl. */
    attach(scene, labelsEl) {
      scene.add(group);
      buildPois(group, labelsEl);
    },
    pointPos,
  };
}
