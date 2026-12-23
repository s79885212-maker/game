// Испорченные effects.json, combat.json, warrior.json для golden: что скажет проверка. C# должен найти те же проблемы
// теми же словами и в том же порядке; остальные файлы он берёт настоящие.

import { validateEffects } from '../../src/world/effects.ts';
import { validateCombat } from '../../src/world/combat.ts';
import { validateWarrior } from '../../src/world/defense.ts';
import type { Valley } from './valley.ts';

type Check = 'effects' | 'combat' | 'warrior';

export function combatErrorCases(v: Valley) {
  const raw: Record<Check, any> = { effects: v.effects, combat: v.combat, warrior: v.warrior };
  const tags = new Set(v.tags);
  const run: Record<Check, (r: any) => string[]> = {
    effects: (r) => validateEffects(r, v.kit.reactions.map((x) => x.id), v.tags, v.pp),
    combat: (r) => validateCombat(r, v.area, tags),
    warrior: (r) => validateWarrior(r, new Set(Object.keys(v.combat.states)), tags, new Set(Object.keys(v.kit.book.world.props))),
  };
  const out: { check: Check; name: string; raw: any; problems: string[] }[] = [];
  const add = (check: Check, name: string, change: (r: any) => void) => {
    const r = JSON.parse(JSON.stringify(raw[check]));
    change(r);
    out.push({ check, name, raw: r, problems: run[check](r) });
  };
  for (const c of ['effects', 'combat', 'warrior'] as const) add(c, 'как есть', () => {});

  add('effects', 'сетка и шаг', (r) => { r.cell = 0; r.tick = 'часто'; });
  add('effects', 'формы', (r) => { delete r.shapes.default; r.shapes.wall.width = 0; r.shapes.ring = { radius: -1 }; r.shapes.beam = { length: 3 }; });
  add('effects', 'нет broken', (r) => { r.broken = 'разбито'; });
  add('effects', 'повтор id и пустое имя', (r) => { r.states.push({ ...r.states[0], name: '' }); });
  add('effects', 'состояния: числа и цвет', (r) => { r.states[1].duration = -1; r.states[0].then = 'зола'; r.states[2].color = 'синий'; delete r.states[3].color; });
  add('effects', 'реакции', (r) => { r.states[0].from = ['ignite', 'нет такой']; r.states[1].from = ['ignite']; });
  add('effects', 'метки и урон', (r) => {
    r.states[0].harm = { dps: -1, adds: 'ой' };
    r.states[0].endsWith = ['x'];
    r.states[0].blockedBy = ['y'];
    r.states[2].add.push('мокрота');
    r.states[2].spread.into = ['сырость'];
  });
  add('effects', 'распространение', (r) => { r.states[0].spread.chance = 2; r.states[2].spread.steps = 1.5; r.states[4].spread.every = 0; });
  add('effects', 'вид превращается в неизвестное', (r) => { r.states = r.states.filter((s: any) => s.id !== 'scorched' && s.id !== 'cut'); });

  add('combat', 'герой', (r) => { r.hero.hp = 0; r.hero.tags.push('герой'); r.hero.respawn.kinds.push('таверна'); });
  add('combat', 'нет героя', (r) => { delete r.hero; });
  add('combat', 'состояния', (r) => { r.states['новое'] = { seconds: 0, move: -1 }; r.states.burning.seconds = '5'; });
  add('combat', 'враг без всего', (r) => { r.enemies[0].hp = 0; delete r.enemies[0].speed; r.enemies[1].sight = -2; delete r.enemies[1].attack; r.enemies[3].parts = []; });
  add('combat', 'враг: повтор, метки, удар', (r) => {
    r.enemies.push({ ...r.enemies[0], tags: ['зверь'], habitat: ['болото'], attack: { damage: 0, reach: 1, windup: 0 } });
    delete r.enemies[2].parts;
    r.enemies[2].spells = [];
  });
  add('combat', 'лагеря', (r) => { r.camps[0].point = 'нигде'; r.camps[1].point = 'start'; r.camps[2].units[0].kind = 'дракон'; r.camps[3].respawn = 0; });
  add('combat', 'поиск дороги', (r) => { r.ai.path.cells = 0; r.ai.path.after = 'сразу'; delete r.ai.path.detour; });
  add('combat', 'охота', (r) => { Object.assign(r.enemies[0].hunt, { sprint: 0, prey: [], every: [5, 2], feed: 'долго' }); delete r.enemies[0].attack; });
  add('combat', 'нет врагов и лагерей', (r) => { delete r.enemies; delete r.camps; });

  add('warrior', 'выносливость и рывок', (r) => { r.stamina.regen = 0; r.dodge.cost = 0; delete r.dodge.invuln; r.dodge.cooldown = -1; });
  add('warrior', 'блок и парирование', (r) => { r.block = { arc: 400, perDamage: 0, move: 2, broken: 'разбит' }; r.parry = { window: 0, cost: 1, stun: 'stunned' }; });
  add('warrior', 'нет разделов', (r) => { delete r.stamina; delete r.dodge; delete r.block; delete r.parry; delete r.physicalTags; });
  add('warrior', 'броня', (r) => {
    r.physicalTags.push('железо');
    Object.assign(r.armor.list[1], { physical: 1.2, move: 0, staminaRegen: 3, props: { блеск: 1, weight: 2.5, charge: -3 } });
    r.armor.default = 'мифрил';
  });
  add('warrior', 'нет брони', (r) => { delete r.armor; });
  add('warrior', 'мана воина', (r) => { r.inner.power.base = -1; r.inner.strike.mana = -1; r.inner.drain = 0; r.inner.body.hp = -3; r.inner.body.physicalFloor = 0; delete r.keys.inner; });
  add('warrior', 'ярость', (r) => { Object.assign(r.inner.look, { color: 'red', embers: 301, rise: 0, fade: 'быстро', aura: 2 }); });
  add('warrior', 'вид удара', (r) => { Object.assign(r.strikeLook.slash, { from: 1.2, to: 1, height: 0, tilt: 2, opacity: 0, segments: 2.5, color: 'red' }); Object.assign(r.strikeLook.arrow, { height: 0, time: -1, opacity: 3 }); });
  add('warrior', 'нет вида удара', (r) => { delete r.strikeLook; });
  add('warrior', 'нет вида и тела', (r) => { delete r.inner.look; delete r.inner.body; delete r.keys; });
  return out;
}
