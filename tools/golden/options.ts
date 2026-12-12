// Опции каста для golden-случаев: окружение, мастерство, контроль, seed, оружие и предметы, штраф готового,
// уровень мага, запас маны. Набор выбирается по номеру цепочки — детерминированно и так, чтобы
// каждая опция встречалась во многих цепочках, но без полного перебора (файл не раздувается).

import type { CastEnv, CastOptions, MagicKit } from '../../src/spell/index.ts';

/** Окружение одной цепочки: без окружения, рядом с аспектом, без аспекта. */
export function envsFor(aspect: string | null, i: number): CastEnv[] {
  const envs: CastEnv[] = [{}];
  if (aspect && i % 3 === 0) envs.push({ near: [aspect] });
  if (aspect && i % 3 === 1) envs.push({ absent: [aspect] });
  return envs;
}

/** Опции в golden: то, что получает castSpell, плюс id оружия и предметов (для сообщений). */
export interface GoldenOptions extends CastOptions {
  weapon?: string | null;
  itemIds?: string[];
}

/** Штраф готового заклинания — из learning.json → ready.penalty. */
export interface Penalty {
  powerMul: number;
  costMul: number;
  stability: number;
  text: string;
}

/** Опции для цепочки номер i в окружении env. Первая — всегда «по умолчанию, без броска». */
export function optionsFor(i: number, env: CastEnv, kit: MagicKit, penalty: Penalty): GoldenOptions[] {
  const base: GoldenOptions = Object.keys(env).length ? { env } : {};
  const out: GoldenOptions[] = [base];
  // Бросок на сбой с разным мастерством и контролем.
  out.push({ ...base, seed: i * 7919 + 13, mastery: (i % 5) / 4, control: ((i * 3) % 5) / 4 });
  const weapons = kit.weapons.map((w) => w.id);
  const items = kit.items.items.map((it) => it.id);
  switch (i % 6) {
    case 0: {
      const weapon = weapons[(i / 6) % weapons.length];
      out.push(withGear({ ...base, seed: i + 1 }, kit, weapon, []));
      break;
    }
    case 1: {
      const list = [items[i % items.length], items[(i + 2) % items.length]];
      out.push(withGear({ ...base, seed: i + 2, mastery: 0.3 }, kit, null, list));
      break;
    }
    case 2:
      out.push({ ...base, penalty, seed: i + 3 });
      break;
    case 3:
      out.push({ ...base, level: i % 7, available: 10 + (i % 4) * 10, seed: i + 4 });
      break;
    case 4: {
      const weapon = weapons[(i * 5) % weapons.length];
      const list = items.filter((_, k) => (k + i) % 3 === 0);
      out.push(withGear({ ...base, penalty, level: 2, mastery: 1, control: 1, seed: i + 5 }, kit, weapon, list));
      break;
    }
    case 5:
      out.push({ ...base, mastery: 0.75, control: 0.1 });
      break;
  }
  return out;
}

function withGear(o: GoldenOptions, kit: MagicKit, weapon: string | null, itemIds: string[]): GoldenOptions {
  const gear = kit.gear(weapon, itemIds);
  return { ...o, weapon, itemIds, gear: { busyHands: gear.busyHands, items: gear.items } };
}

/** Много бросков одной цепочки: виды сбоя и их тексты. */
export function seedSweep(count: number): GoldenOptions[] {
  return Array.from({ length: count }, (_, s) => ({ seed: s }));
}
