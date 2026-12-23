// Кто живёт в долине: враги и бой (src/world/combat.ts), мирные существа (fauna.ts), добыча (loot.ts) — и как они нарисованы
// (valley-enemies.js, valley-creatures.js). Лагеря стоят на точках области, ИИ ходит по тем же правилам шага, что и герой.

import * as THREE from 'three';
import { greedyReach } from './world/walk.js';
import { createCombat } from './world/combat.js';
import { createEnemyView } from './valley-enemies.js';
import { createCreatureView, createLootView } from './valley-creatures.js';
import { placeCreatures } from './world/creatures.js';
import { createFauna } from './world/fauna.js';
import { createLoot } from './world/loot.js';

/**
 * ?hunt=1: показать охоту. Стадо оленей переезжает в ~140 м от логова волков (туда, куда волк дойдёт без
 * поиска дороги), стая голодает раз в 5–10 с. Данные боя копируются — файлы не меняются.
 */
function huntDemo(places, combatData, area, walker) {
  const den = area.points.find((p) => p.id === 'wolves')?.pos;
  const deer = places.creatures.filter((c) => c.species === 'deer');
  if (!den || !deer.length) return combatData;
  let spot = null;
  for (let r = 140; r >= 60 && !spot; r -= 20) {
    for (let a = 0; a < Math.PI * 2 && !spot; a += 0.05) {
      const x = den[0] + Math.cos(a) * r;
      const z = den[1] + Math.sin(a) * r;
      if (walker.canStand(x, z) && greedyReach(walker, den[0], den[1], x, z)) spot = [x, z];
    }
  }
  if (!spot) {
    console.warn('?hunt=1: у логова волков нет места, куда волк дойдёт без поиска дороги.');
    return combatData;
  }
  const herd = deer[0].herd;
  const [lx, lz] = [deer[0].x, deer[0].z];
  for (const c of places.creatures) {
    if (c.herd !== herd) continue;
    c.x = spot[0] + (c.x - lx);
    c.z = spot[1] + (c.z - lz);
    if (!walker.canStand(c.x, c.z)) [c.x, c.z] = spot;
  }
  const data = structuredClone(combatData);
  for (const k of data.enemies) if (k.hunt) k.hunt.every = [5, 10];
  console.info(`?hunt=1: стадо оленей у (${spot[0].toFixed(0)}, ${spot[1].toFixed(0)}), в ${Math.hypot(spot[0] - den[0], spot[1] - den[1]).toFixed(0)} м от логова.`);
  return data;
}

export function createLife(valley) {
  const {
    creatureSetup, area, t, props, propsParams, combatSetup, walker, magic, react, ax, az, standY, render, toArea,
  } = valley;

  // Ядро считает в координатах области, как бой. Час дня — ?hour= (0–24, по умолчанию полдень: свет в долине
  // не меняется, и ночь была бы видна только по оленям); ?day=N — сутки за N минут, начиная с ?hour=.
  // ?hunt=1 — стадо оленей ставится рядом с логовом волков, и стая быстро голодает: так видно охоту
  // сразу, а не через минуту-две (docs/world/creature-behavior.md).
  const query = new URLSearchParams(globalThis.location?.search ?? '');
  const startHour = Number(query.get('hour') ?? 12) || 0;
  const dayMinutes = Number(query.get('day') ?? 0);
  const hourAt = (t) => (dayMinutes > 0 ? (startHour + (t / 60 / dayMinutes) * 24) % 24 : startHour);
  const places = creatureSetup ? placeCreatures(area, t, props, propsParams, creatureSetup.data) : null;
  const behavior = creatureSetup?.data.behavior ?? null;
  let combatData = combatSetup.data;
  if (places && behavior && query.has('hunt')) combatData = huntDemo(places, combatData, area, walker);
  const fauna = places && behavior ? createFauna(places.creatures, places.swarms, behavior, combatData.states, walker, creatureSetup.data.seed) : null;
  const loot = fauna && creatureSetup.loot ? createLoot(creatureSetup.loot) : null;
  /** События существ и добычи с прошлого кадра: забирает сцена (wild.drain). */
  const wildEvents = [];

  const combat = createCombat(area, combatData, walker, {
    // Волки охотятся на оленей (enemies.ts → hunt): добыча — из fauna, укус — fauna.hurt.
    wild: fauna
      ? {
          prey: (now) => fauna.prey(now),
          night: () => fauna.night,
          bite: (id, damage, fx, fz, now) => {
            const a = fauna.byId(id);
            if (a) wildEvents.push(...fauna.hurt(a, damage, fx, fz, now, 'predator'));
          },
        }
      : undefined,
    tagsAt: magic.tagsAt,
    harmAt: (x, z) => magic.stateAt(x, z)?.harm ?? null,
    spell: combatSetup.enemySpell,
    pool: combatSetup.pool,
    react,
    // Защита героя (src/world/defense.ts): рывок, блок, парирование, броня; guard — оружие в руке.
    defense: combatSetup.defense,
    guard: combatSetup.guard,
  });
  const enemyView = createEnemyView(combat, { ax, az, groundAt: standY, far: render.enemies.far });

  // ---------- существа ----------
  // Мирные — по data/creatures.json (src/world/creatures.ts), врагам с моделью — модель поверх их сущности:
  // фигуры-заглушки остаются невидимыми, по ним целится клик.
  const creatureView = creatureSetup
    ? createCreatureView({
        places,
        models: creatureSetup.models,
        enemies: enemyView.entities,
        data: creatureSetup.data,
        fauna,
        ax,
        az,
        groundAt: standY,
        far: render.enemies.far,
        corpse: combatSetup.data.ai.corpse,
      })
    : null;
  if (creatureView) {
    const unseen = new THREE.MeshBasicMaterial({ visible: false });
    for (const m of enemyView.meshes) {
      if (!m.userData.entities.every((e) => creatureView.modeled.has(e))) continue;
      m.material = unseen;
      m.castShadow = false;
    }
  }
  const lootView = loot ? createLootView({ loot, ax, az, groundAt: standY }) : null;
  /** Хищники для оленей — живые охотники (у вида есть hunt). */
  const hunters = combat.enemies.list.filter((e) => e.type.hunt);
  const predators = [];
  /** Что существа знают о мире — один объект на все кадры. */
  const faunaView = { hero: { x: 0, z: 0, alive: true, hidden: 1 }, predators, hour: 12 };

  /**
   * Мирные существа и добыча или null: fauna и loot — ядро, animals — существа с узлами сцены (цели),
   * drain() — события с прошлого кадра (ранен, пал, подобрал…), hour() — час дня сейчас.
   */
  const wild = fauna
    ? {
        fauna,
        loot,
        animals: creatureView?.animals ?? [],
        drain: () => wildEvents.splice(0),
        hour: () => faunaView.hour,
      }
    : null;

  /** Каждый кадр: враги, существа и добыча. t — секунды, dt — шаг. */
  function updateLife(t, dt, camera, playerPos) {
    enemyView.update(t, dt, camera.position);
    if (fauna) {
      // Жизнь существ: герой — по координатам области, хищники — живые волки.
      const hero = faunaView.hero;
      if (playerPos) [hero.x, hero.z] = toArea(playerPos.x, playerPos.z);
      hero.alive = !!playerPos && combat.hero.alive;
      hero.hidden = combat.hero.status.hidden;
      predators.length = 0;
      for (const e of hunters) if (e.mode !== 'dead') predators.push(e);
      faunaView.hour = hourAt(t);
      wildEvents.push(...fauna.update(t, dt, faunaView));
      if (loot) wildEvents.push(...loot.update(t, hero.x, hero.z, hero.alive));
    }
    creatureView?.update(t, dt, camera.position);
    lootView?.update(t);
  }

  return { enemyView, creatureView, lootView, combat, wild, updateLife };
}
