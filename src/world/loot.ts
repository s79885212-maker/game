// Добыча: павший (мирное существо или враг) роняет предметы по своей таблице, они лежат на земле, герой
// подбирает их, проходя рядом, — в сумку. Замысел — docs/world/creature-behavior.md, числа — data/loot.json.
// Без движка и без Node API (C# — Runtime/Core/World/Loot.cs). Бросок детерминированный: seed, имя павшего
// и номер его смерти дают одно и то же на любой машине.

import { hash } from './noise.ts';

export interface LootItem {
  name: string;
  kind: string;
  color: string;
}

export interface LootEntry {
  item: string;
  /** Вероятность 0…1 (нет — 1). */
  chance?: number;
  /** Сколько [от, до] (нет — 1). */
  count?: [number, number];
}

export interface LootData {
  seed: number;
  pickup: number;
  lasts: number;
  stack: number;
  scatter: number;
  items: Record<string, LootItem>;
  tables: Record<string, LootEntry[]>;
}

/** Предмет на земле. */
export interface Drop {
  id: number;
  item: string;
  count: number;
  x: number;
  z: number;
  /** Когда исчезнет, если не подобрать. */
  until: number;
}

export type LootEvent =
  | { type: 'drop'; drop: Drop }
  | { type: 'pickup'; drop: Drop; taken: number }
  | { type: 'full'; drop: Drop }
  | { type: 'expire'; drop: Drop };

/** Число из строки (FNV-1a по кодам UTF-16): одинаково в TS и C#. */
export function keyHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

/**
 * Бросок по таблице: что выпало. key — имя павшего (id существа или врага), n — номер его смерти.
 * Нет таблицы — ничего.
 */
export function rollLoot(d: LootData, table: string, key: string, n: number): { item: string; count: number }[] {
  const out: { item: string; count: number }[] = [];
  const rows = d.tables[table];
  if (!rows) return out;
  const k = keyHash(key);
  rows.forEach((row, i) => {
    const r = (j: number) => hash(k, n * 64 + i * 4 + j, d.seed);
    if (r(0) >= (row.chance ?? 1)) return;
    const [a, b] = row.count ?? [1, 1];
    out.push({ item: row.item, count: a + Math.min(b - a, Math.floor(r(1) * (b - a + 1))) });
  });
  return out;
}

export function createLoot(d: LootData) {
  const drops: Drop[] = [];
  const bag = new Map<string, number>();
  let nextId = 1;

  return {
    drops,
    bag,
    data: d,

    /**
     * Павший уронил добычу: таблица table, где (x, z), имя key и номер смерти n.
     * Предметы раскатываются вокруг на scatter м (по seed).
     */
    drop(table: string, key: string, n: number, x: number, z: number, now: number): LootEvent[] {
      const events: LootEvent[] = [];
      const k = keyHash(key);
      rollLoot(d, table, key, n).forEach((r, i) => {
        const a = hash(k, n * 64 + 40 + i, d.seed + 1) * Math.PI * 2;
        const rr = d.scatter * (0.4 + 0.6 * hash(k, n * 64 + 50 + i, d.seed + 1));
        const drop: Drop = { id: nextId++, item: r.item, count: r.count, x: x + Math.cos(a) * rr, z: z + Math.sin(a) * rr, until: now + d.lasts };
        drops.push(drop);
        events.push({ type: 'drop', drop });
      });
      return events;
    },

    /** Шаг: герой (живой) подбирает то, что ближе pickup; залежавшееся исчезает. */
    update(now: number, hx: number, hz: number, alive: boolean): LootEvent[] {
      const events: LootEvent[] = [];
      for (let i = drops.length - 1; i >= 0; i--) {
        const dr = drops[i];
        if (now >= dr.until) {
          drops.splice(i, 1);
          events.push({ type: 'expire', drop: dr });
          continue;
        }
        if (!alive || Math.hypot(dr.x - hx, dr.z - hz) > d.pickup) continue;
        const have = bag.get(dr.item) ?? 0;
        const taken = Math.min(dr.count, d.stack - have);
        if (taken <= 0) {
          events.push({ type: 'full', drop: dr });
          continue;
        }
        bag.set(dr.item, have + taken);
        dr.count -= taken;
        events.push({ type: 'pickup', drop: dr, taken });
        if (dr.count <= 0) drops.splice(i, 1);
      }
      return events;
    },

    /** Название предмета (для журнала). */
    nameOf(item: string) {
      return d.items[item]?.name ?? item;
    },

    reset() {
      drops.length = 0;
      bag.clear();
    },
  };
}

export type Loot = ReturnType<typeof createLoot>;

/** Проверка data/loot.json: предметы в таблицах есть, числа в пределах; owners — у кого таблица должна быть. */
export function validateLoot(d: LootData, owners: string[]): string[] {
  const problems: string[] = [];
  for (const f of ['pickup', 'lasts', 'stack'] as const) if (!(d[f] > 0)) problems.push(`loot.json: ${f} должен быть > 0`);
  for (const [id, it] of Object.entries(d.items)) {
    if (!it.name) problems.push(`loot.json: у предмета ${id} нет name`);
    if (!/^#[0-9a-f]{6}$/.test(it.color ?? '')) problems.push(`loot.json: у предмета ${id} цвет не #rrggbb`);
  }
  for (const [t, rows] of Object.entries(d.tables)) {
    for (const r of rows) {
      if (!d.items[r.item]) problems.push(`loot.json: таблица ${t} — нет предмета ${r.item}`);
      if (r.chance !== undefined && !(r.chance > 0 && r.chance <= 1)) problems.push(`loot.json: таблица ${t}, ${r.item} — chance 0…1`);
      if (r.count && !(r.count[0] >= 1 && r.count[1] >= r.count[0])) problems.push(`loot.json: таблица ${t}, ${r.item} — count [от ≥ 1, до ≥ от]`);
    }
  }
  for (const o of owners) if (!d.tables[o]) problems.push(`loot.json: нет таблицы для ${o}`);
  return problems;
}
