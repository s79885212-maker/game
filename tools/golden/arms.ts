// Golden: оружие, зачарование, мана воина, предметы и руки (src/spell/weapon.ts, enchant.ts, inner.ts, gear.ts, kit.ts).

import { castSpell, describeItem, describeWeapon, empowerMove, enchantFromSpell, enchantMove } from '../../src/spell/index.ts';
import type { InnerStrike, MagicKit, MoveUse, StrikeResult } from '../../src/spell/index.ts';

/** Метки целей: чисто, каждая метка, с которой вообще что-то реагирует, и несколько сразу. */
function targetTags(kit: MagicKit): string[][] {
  const each = [...new Set(kit.reactions.flatMap((r) => [r.a, r.b]))];
  return [[], ...each.map((t) => [t]), ['wet', 'conductive', 'flammable'], ['solid', 'cold', 'brittle', 'heavy'], each];
}

/** Заклинания «На оружие»: обычные, слабые, сильные, без вещества и не на оружие (зачарования нет). */
const ENCHANTS = [
  'FLAME-WEAPON', 'FROST-WATER-WEAPON', 'BOLT-WEAPON', 'TERRA:40-STONE-SHARP-WEAPON', 'FLAME:60-HEAT-POWER:2-WEAPON',
  'SHADOW-POISON-WEAPON', 'WEAPON', 'FLAME-ORB-THROW-FORWARD',
];

const BONUSES = [undefined, { damage: 1.18, stamina: 0.85, time: 0.91 }, { damage: 1.3, stamina: 0.75, time: 0.85 }];

const hitJson = (r: StrikeResult) => ({ damage: r.damage, tags: r.tags, reactions: r.reactions.map((x) => x.id), adds: r.adds, parts: r.parts });

const moveJson = (u: MoveUse, targets: string[][]) => ({
  move: u.move.id,
  name: u.name,
  damage: u.damage,
  stamina: u.stamina,
  time: u.time,
  reach: u.reach,
  arc: u.arc,
  ranged: u.ranged,
  push: u.push,
  state: u.state,
  hits: targets.map((t) => hitJson(u.hit(t))),
});

export function armsGolden(kit: MagicKit, strike: InnerStrike) {
  const targets = targetTags(kit);
  // Приёмам с зачарованием хватает части целей: иначе файл раздувается, а правила те же.
  const few = targets.filter((_, i) => i % 4 === 0);
  const enchants = ENCHANTS.map((chain) => ({ chain, enchant: enchantFromSpell(castSpell(chain, kit.book), kit.book, kit.world) }));
  const weapons = kit.weapons.map((w) => {
    const k = kit.weapon(w.id)!;
    const uses = k.kindDef.moves.flatMap((m, i) =>
      BONUSES.map((bonus, b) => {
        // Приём — то по номеру, то по id: оба способа должны давать одно и то же.
        const which = b % 2 ? m.id : i;
        const use = k.move(which, bonus)!;
        return {
          which,
          bonus,
          use: moveJson(use, targets),
          empowered: [1, 1.6].map((power) => {
            const e = empowerMove(use, strike, power);
            return { power, mana: e.mana, use: moveJson(e, few) };
          }),
          // Зачарование и мана воина поверх него (plain — урон приёма без зачарования).
          enchanted: enchants.flatMap(({ chain, enchant }) => {
            if (!enchant) return [];
            const on = enchantMove(use, enchant, kit.reactions);
            return [{ chain, use: moveJson(on, few), empowered: moveJson(empowerMove(on, strike, 1.45, use.damage), few) }];
          }),
        };
      }),
    );
    return {
      id: w.id,
      kind: k.kindDef.id,
      model: k.model,
      describe: describeWeapon(w, (t) => kit.tagName(t)),
      strikes: targets.map((t) => hitJson(k.hit(t))),
      uses,
      noMove: [k.move(99), k.move('нет такого')],
    };
  });
  return { targets, few, strike, enchantPower: 1.45, enchants, weapons };
}

/** Руки и предметы: каждое оружие (и пустые руки) × наборы предметов; запас маны; метки по свойствам (броня). */
export function gearGolden(kit: MagicKit) {
  const ids = kit.items.items.map((x) => x.id);
  const sets = [
    [],
    ...ids.map((x) => [x]),
    ...ids.map((x, i) => [x, ids[(i + 1) % ids.length], ids[(i + 3) % ids.length]]),
    ids,
    [...ids].reverse(),
    ['НЕТ_ТАКОГО', ids[0], ids[0]],
  ];
  const cases = [null, ...kit.weapons.map((w) => w.id), 'НЕТ_ТАКОГО'].flatMap((weapon) =>
    sets.map((items) => {
      const g = kit.gear(weapon, items);
      return { weapon, items, busyHands: g.busyHands, on: g.items.map((x) => x.id), off: g.off.map((x) => ({ id: x.item.id, why: x.why })), mana: g.mana };
    }),
  );
  const describe = kit.items.items.map((it) => ({ id: it.id, text: describeItem(it, (a) => kit.book.world.aspects[a].name) }));
  const pools = [[0, 0], [3, 15], [7, 0]].map(([level, extra]) => ({ level, extra, pool: kit.pool(level, extra) }));
  const props = Object.keys(kit.book.world.props).flatMap((p) => [-2, -1, 0, 1, 2].map((v) => ({ props: { [p]: v }, tags: kit.propTags({ [p]: v }) })));
  return { cases, describe, pools, props };
}
