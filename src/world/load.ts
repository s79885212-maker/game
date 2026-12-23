// Загрузка схемы области с диска (только Node: инструменты и тесты).
// В браузере читайте /data/area.json через fetch и проверяйте той же validateArea.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Area } from './area.ts';
import type { WarriorParams } from './defense.ts';
import type { TerrainParams } from './terrain.ts';
import type { PropsParams } from './props.ts';
import type { GroundParams } from './ground-shade.ts';
import type { PathParams } from './paths.ts';
import type { ClutterParams } from './clutter.ts';
import type { EffectsParams } from './effects.ts';
import type { CombatData } from './combat.ts';
import type { LookParams } from './look.ts';
import type { DayParams } from './daycycle.ts';
import type { SummonLookData } from './summon-look.ts';
import type { SettlementsData } from './settlement.ts';
import type { CreaturesData } from './creatures.ts';
import type { LootData } from './loot.ts';
import { expandSettlements } from './settlement.ts';

export const DATA_DIR = join(import.meta.dirname, '..', '..', 'data');

function readJson(file: string): any {
  const path = join(DATA_DIR, file);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`Не удалось прочитать ${path}: ${(err as Error).message}`);
  }
}

/** Область вместе с поселениями (data/settlements.json): город — обычные зоны, улицы, дома и точки. */
export function loadArea(): Area {
  return expandSettlements(loadAreaRaw(), loadSettlements());
}

/** Только data/area.json, без поселений. */
export function loadAreaRaw(): Area {
  return readJson('area.json') as Area;
}

/** Поселения: город, деревни (data/settlements.json); нет файла — null. */
export function loadSettlements(): SettlementsData | null {
  return existsSync(join(DATA_DIR, 'settlements.json')) ? (readJson('settlements.json') as SettlementsData) : null;
}

export function loadTerrainParams(): TerrainParams {
  return readJson('terrain.json') as TerrainParams;
}

export function loadProps(): PropsParams {
  return readJson('props.json') as PropsParams;
}

/** Как магия меняет мир (data/effects.json). */
export function loadEffects(): EffectsParams {
  return readJson('effects.json') as EffectsParams;
}

/** Бой: герой, состояния, враги, лагеря (data/combat.json). */
export function loadCombat(): CombatData {
  return readJson('combat.json') as CombatData;
}

/** Все метки, известные игре (ключи data/tags.json). */
export function loadKnownTags(): string[] {
  return Object.keys(readJson('tags.json').names);
}

/** Вид мира в движке: cel-shading, трава, вода, горы, небо (data/look.json). */
export function loadLook(): LookParams {
  return readJson('look.json') as LookParams;
}

/** Смена дня и ночи: часы мира, путь солнца и луны, свет по времени суток (data/daycycle.json). */
export function loadDayCycle(): DayParams {
  return readJson('daycycle.json') as DayParams;
}

/** Вид призванных существ: модели, поверхности, свет, частицы (data/summons.json). */
export function loadSummonLook(): SummonLookData {
  return readJson('summons.json') as SummonLookData;
}

/** Выносливость и защита героя (data/warrior.json, этап О1). */
export function loadWarrior(): WarriorParams {
  return readJson('warrior.json') as WarriorParams;
}

/** Натуральные тропинки (data/paths.json). */
export function loadPaths(): PathParams {
  return readJson('paths.json') as PathParams;
}

/** Земля вблизи: рисованные текстуры, рельеф, дорога (data/ground.json). */
export function loadGround(): GroundParams {
  return readJson('ground.json') as GroundParams;
}

/** Мелочь под ногами вокруг камеры (data/clutter.json). */
export function loadClutter(): ClutterParams {
  return readJson('clutter.json') as ClutterParams;
}

/** Существа: виды, модели, где пасутся и где рои мотыльков (data/creatures.json). */
export function loadCreatures(): CreaturesData {
  return readJson('creatures.json') as CreaturesData;
}

/** Добыча: предметы и таблицы (data/loot.json). */
export function loadLoot(): LootData {
  return readJson('loot.json') as LootData;
}
