// Загрузка долины: таблицы data/*.json, проверка каждой понятным текстом, рельеф в фоне, модели объектов и существ.

import { validateArea } from './world/area.js';
import { expandSettlements } from './world/settlement.js';
import { generateTerrain } from './world/terrain.js';
import { validateProps } from './world/props.js';
import { validateEffects } from './world/effects.js';
import { validateCombat } from './world/combat.js';
import { loadCreatureModels } from './valley-creatures.js';
import { validateCreatures } from './world/creatures.js';
import { validateFauna } from './world/fauna.js';
import { validateLoot } from './world/loot.js';
import { loadPropModels } from './prop-models.js';
import { clutterModelKinds } from './valley-nature.js';
import { validatePaths } from './world/paths.js';
import { validateGround } from './world/ground-shade.js';
import { validateClutter } from './world/clutter.js';
import { validateDayCycle } from './world/daycycle.js';

/** Общая с Unity математика воды (WaterMath.hlsl) — лежит рядом с data. */
async function fetchShader(base, file) {
  const url = `${base.replace(/\/?data\/?$/, '') || '.'}/shaders/${file}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Не удалось загрузить ${url}: ${res.status}`);
  return res.text();
}

async function fetchJson(base, file) {
  const res = await fetch(`${base.replace(/\/$/, '')}/${file}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Не удалось загрузить ${file}: ${res.status}`);
  return res.json();
}

/** Строит рельеф в фоновом потоке; если браузер не умеет модульные воркеры — прямо здесь. */
function buildTerrain(area, params) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' });
    } catch {
      resolve(generateTerrain(area, params));
      return;
    }
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.terrain);
    };
    worker.onerror = () => {
      worker.terminate();
      resolve(generateTerrain(area, params));
    };
    worker.postMessage({ area, params });
  });
}

/**
 * Читает данные долины, проверяет их и строит рельеф. Ошибки данных — понятным текстом.
 * reactionIds — id реакций для проверки effects.json.
 */
export async function loadValleyData(base, reactionIds) {
  const [rawArea, settlements, params, propsParams, tags, render, effects, combat, paths, clutter, look, waterMath, creatures, loot, groundParams, dayParams] = await Promise.all([
    fetchJson(base, 'area.json'),
    // Поселения (город Рунгард): зоны, улицы, стены и участки — в мировые координаты, как в npm run terrain.
    fetchJson(base, 'settlements.json').catch(() => null),
    fetchJson(base, 'terrain.json'),
    fetchJson(base, 'props.json'),
    fetchJson(base, 'tags.json'),
    fetchJson(base, 'render.json'),
    fetchJson(base, 'effects.json'),
    fetchJson(base, 'combat.json'),
    // Природа: натуральные тропинки и мелочь под ногами. Нет файла — без них, как раньше.
    fetchJson(base, 'paths.json').catch(() => null),
    fetchJson(base, 'clutter.json').catch(() => null),
    // Вид воды и дна: цвета и числа общие с Unity, формулы — тоже (web/valley-water.js).
    fetchJson(base, 'look.json'),
    fetchShader(base, 'WaterMath.hlsl'),
    // Существа (росолени, мохоспины, модели волков и болотников, мотыльки). Нет файла — без них.
    fetchJson(base, 'creatures.json').catch(() => null),
    // Добыча с павших (src/world/loot.ts). Нет файла — без добычи.
    fetchJson(base, 'loot.json').catch(() => null),
    // Рисунок земли вблизи (ground-material.js). Нет файла — земля гладкая, как раньше.
    fetchJson(base, 'ground.json').catch(() => null),
    // Смена дня и ночи (valley-daylight.js). Нет файла — всегда ясный день, как раньше.
    fetchJson(base, 'daycycle.json').catch(() => null),
  ]);
  const area = expandSettlements(rawArea, settlements);
  const known = Object.keys(tags.names);
  const problems = validateArea(area, known);
  if (problems.length) throw new Error('В data/area.json есть ошибки:\n- ' + problems.join('\n- '));
  const propProblems = validateProps(propsParams, area, known);
  if (propProblems.length) throw new Error('В data/props.json есть ошибки:\n- ' + propProblems.join('\n- '));
  const effectProblems = validateEffects(effects, reactionIds, known, propsParams);
  if (effectProblems.length) throw new Error('В data/effects.json есть ошибки:\n- ' + effectProblems.join('\n- '));
  const combatProblems = validateCombat(combat, area, new Set(known));
  if (combatProblems.length) throw new Error('В data/combat.json есть ошибки:\n- ' + combatProblems.join('\n- '));
  const pathProblems = paths ? validatePaths(paths, area) : [];
  if (pathProblems.length) throw new Error('В data/paths.json есть ошибки:\n- ' + pathProblems.join('\n- '));
  const clutterProblems = clutter ? validateClutter(clutter, area) : [];
  if (clutterProblems.length) throw new Error('В data/clutter.json есть ошибки:\n- ' + clutterProblems.join('\n- '));
  const groundProblems = groundParams ? validateGround(groundParams, area) : [];
  if (groundProblems.length) throw new Error('В data/ground.json есть ошибки:\n- ' + groundProblems.join('\n- '));
  const dayProblems = dayParams ? validateDayCycle(dayParams, look, new Set(propsParams.kinds.map((k) => k.id))) : [];
  if (dayProblems.length) throw new Error('В data/daycycle.json есть ошибки:\n- ' + dayProblems.join('\n- '));
  const creatureProblems = creatures ? validateCreatures(creatures, area, propsParams) : [];
  if (creatureProblems.length) throw new Error('В data/creatures.json есть ошибки:\n- ' + creatureProblems.join('\n- '));
  if (creatures?.behavior) {
    const lootTables = new Set(Object.keys(loot?.tables ?? {}));
    // Без loot.json таблицы добычи не проверяем: существа живут, но ничего не роняют.
    const faunaProblems = validateFauna(creatures.behavior, creatures.species, new Set(known), loot ? lootTables : new Set(Object.values(creatures.behavior.species).map((b) => b.loot)));
    if (faunaProblems.length) throw new Error('В data/creatures.json → behavior есть ошибки:\n- ' + faunaProblems.join('\n- '));
  }
  const lootProblems = loot ? validateLoot(loot, [...combat.enemies.map((e) => e.id), ...Object.values(creatures?.behavior?.species ?? {}).map((b) => b.loot)]) : [];
  if (lootProblems.length) throw new Error('В data/loot.json есть ошибки:\n- ' + lootProblems.join('\n- '));
  // Модели объектов (webModel в props.json) — дальние уровни — грузятся, пока строится рельеф. Папка art/models лежит рядом с data.
  const artBase = `${base.replace(/\/?data\/?$/, '') || '.'}/art/models`;
  const [terrain, propModels, creatureModels] = await Promise.all([
    buildTerrain(area, params),
    loadPropModels(artBase, [...propsParams.kinds, ...clutterModelKinds(clutter)]),
    creatures ? loadCreatureModels(artBase, creatures) : null,
  ]);
  return {
    area,
    params,
    t: terrain,
    propsParams,
    render,
    effects,
    combat,
    propModels: propModels.models,
    loadLevel: propModels.load,
    nature: { paths, clutter, look, waterMath, ground: groundParams, day: dayParams },
    creatureSetup: creatures && creatureModels && { data: creatures, models: creatureModels, loot },
  };
}
