// Испорченные данные остальных файлов магии для golden: что именно скажет проверка (как tools/golden/book.ts
// для блоков и веществ). C# должен найти те же проблемы теми же словами и в том же порядке.
// В golden пишется сам испорченный JSON; остальные файлы C# берёт настоящие.

import {
  createGrowthRules, createItemRules, createKinds, createLearningRules, createMagicWorldRules, createMasteryRules, createReactions, createWeapons,
  loadVisualRules, validateArmsMastery,
} from '../../src/spell/index.ts';
import type { MagicKit } from '../../src/spell/index.ts';

/** Сырые файлы (как на диске). */
export interface RawData {
  mastery: any;
  world: any;
  visual: any;
  items: any;
  learning: any;
  reactions: any;
  weapons: any;
  growth: any;
}

/** Известные id из других файлов. */
export interface Known {
  tags: string[];
  states: string[];
  points: string[];
  enemies: string[];
}

/** Что проверяем: файл или его часть (kinds и armsMastery — из weapons.json). */
type Check = keyof RawData | 'kinds' | 'armsMastery';

export interface DataErrorCase {
  check: Check;
  name: string;
  raw: any;
  /** Текст ошибки; null — данные прошли проверку. */
  error: string | null;
}

export function dataErrorCases(raw: RawData, kit: MagicKit, known: Known): DataErrorCase[] {
  const { book } = kit;
  const checks: Record<Check, (r: any) => unknown> = {
    mastery: (r) => createMasteryRules(r),
    world: (r) => createMagicWorldRules(r, book, { tags: known.tags, reactions: kit.reactions.map((x) => x.id), combatStates: known.states }),
    visual: (r) => loadVisualRules(r, book),
    items: (r) => createItemRules(r, Object.keys(book.world.aspects), kit.weapons),
    learning: (r) => createLearningRules(r, book, { points: known.points, enemies: known.enemies }),
    reactions: (r) => createReactions(r, known.tags),
    weapons: (r) => createWeapons(r, known.tags),
    kinds: (r) => createKinds(r, known.states),
    armsMastery: (r) => {
      const problems = validateArmsMastery(r.mastery);
      if (problems.length) throw new Error(problems.join('\n'));
    },
    growth: (r) => createGrowthRules(r, kit.kinds.map((k) => k.id)),
  };
  const out: DataErrorCase[] = [];
  const add = (check: Check, name: string, change: (r: any) => void) => {
    const file = check === 'kinds' || check === 'armsMastery' ? 'weapons' : check;
    const r = JSON.parse(JSON.stringify(raw[file]));
    change(r);
    let error: string | null = null;
    try {
      checks[check](r);
    } catch (err) {
      error = (err as Error).message;
    }
    out.push({ check, name, raw: r, error });
  };
  const clear = (r: any) => Object.keys(r).forEach((k) => delete r[k]);

  for (const check of Object.keys(checks) as Check[]) add(check, 'данные как есть', () => {});

  add('mastery', 'уровни и прибавки', (r) => {
    r.levels.xp = [0, 10, 10];
    r.gain.window = 2.5;
    r.gain.repeatMul = 1;
    r.gain.teacher.book = 0.5;
    r.gain.comboNeeds = 'три';
    delete r.gain.base;
  });
  add('mastery', 'ржавчина, запас, талант', (r) => {
    r.rust.spamAfter = 20;
    r.rust.recoverMul = 1;
    delete r.mage.pool;
    r.mage.levelXp = [1, 2];
    r.mage.control.max = 2;
    r.talent = { min: 1, max: 0.5, default: 3 };
  });
  add('mastery', 'пусто', clear);

  add('world', 'метки и вещества', (r) => {
    r.tags.props.push({ prop: 'banana', min: 1, tag: 'нет_метки' });
    r.tags.states.banana = ['hot', 'нет_метки'];
    r.tags.motion.thrown = ['нет_метки'];
    r.tags.materials.banana = ['нет_метки'];
    r.places.list.push({ material: 'banana', reaction: 'нет_реакции' });
    r.applies.list.push({ prop: 'banana', material: 'banana', state: 'нет_состояния' });
  });
  add('world', 'числа явлений', (r) => {
    delete r.harm.motions;
    r.geometry.thrown = 5;
    r.lifetime = { base: 0, manaExp: 2 };
    r.charm = { state: 'banana', hpPerPower: 0 };
    r.timeStop = { state: 'timestopped', maxSeconds: -1 };
    delete r.illusion.speed;
    r.dispel.states.push('banana');
    delete r.dispel.ward;
    r.raise = {};
    r.enchant.damagePerPower = 0;
  });
  add('world', 'призыв', (r) => {
    r.summon.hp = { perPower: 0, per: { banana: 1 }, minMul: 3 };
    r.summon.speed.max = 0.5;
    r.summon.names.banana = 'Банан';
    delete r.summon.damage;
    delete r.summon.unnamed;
    r.summon.limit = '3';
  });
  add('world', 'нет призыва', (r) => delete r.summon);
  add('world', 'пусто', clear);

  add('visual', 'цвета, движения, сбои', (r) => {
    delete r.aspectColor[Object.keys(r.aspectColor).find((k) => k !== '_')!];
    r.motion.BANANA = 'x';
    delete r.failure[book.stability.failures[0].id];
    r.unstableFrom = 2;
    r.slots.keys = [];
  });

  add('items', 'предметы', (r) => {
    r.maxRings = 1.5;
    r.items.push({ ...r.items[0], kind: 'banana', hands: 5, stability: 1, control: -1, mana: -5, aspect: 'banana', aspectPower: 0.5 });
    Object.assign(r.items.find((x: any) => x.kind === 'ring'), { hands: 1, aspect: null, aspectPower: 2 });
    r.items.find((x: any) => x.kind === 'wand').hands = 0;
  });
  add('items', 'посоха оружия нет в списке', (r) => (r.items = []));
  add('items', 'посох оружия — кольцо', (r) => {
    const focus = kit.weapons.find((w) => w.focus)!.focus;
    Object.assign(r.items.find((x: any) => x.id === focus), { kind: 'ring', hands: 0 });
  });

  add('learning', 'старт, учёба, находки', (r) => {
    r.start.blocks = ['ORB', 'BANANA'];
    r.start.ready.push('banana');
    r.visitRadius = 0;
    r.teach.list.push({ point: 'banana', blocks: ['BANANA'], ready: ['banana'] });
    delete r.find.list[0].text;
  });
  add('learning', 'подсмотреть, открыть, готовые', (r) => {
    r.peek.times = 0;
    r.peek.list.push({ enemy: 'banana', blocks: ['BANANA'] });
    r.discover.list.push({ block: 'BANANA', makes: 'banana', uses: 'ORB', times: 0, text: 'т' }, { block: 'ORB', uses: 'ORB', times: 1, text: 'т' });
    r.ready.penalty = { powerMul: 2, costMul: 0.5, stability: 1 };
    r.ready.list.push({ id: 'x', name: 'x', chain: 'BANANA-ORB' });
  });
  add('learning', 'блоки негде взять', (r) => (r.teach.list = []));
  add('learning', 'пусто', clear);

  add('reactions', 'повтор, метки, прибавка', (r) => {
    r.reactions.push({ ...r.reactions[0], a: 'banana', adds: ['banana2'], powerBonus: -1 });
  });
  add('weapons', 'числа и метки', (r) => {
    Object.assign(r.weapons[0], { damage: -1, tags: ['banana'], stamina: -1, guard: 2, kind: 'banana' });
  });
  add('weapons', 'нет оружия', (r) => (r.weapons = []));
  add('kinds', 'виды и приёмы', (r) => {
    Object.assign(r.kinds[0], { group: 'banana', hands: 3 });
    r.kinds[0].moves.push({ ...r.kinds[0].moves[0], damageMul: 0, reachMul: -1, arc: 400, push: 0, state: 'banana' });
    r.kinds[1].moves = [];
  });
  add('armsMastery', 'опыт и уровни', (r) => {
    r.mastery.xp = { enemy: 1, dummy: 1, object: -1, air: 2 };
    r.mastery.variety.repeatMul = 2;
    r.mastery.levels = [10, 5];
    r.mastery.perLevel.stamina = 0.9;
  });
  add('armsMastery', 'почти пусто', (r) => (r.mastery = { levels: [] }));

  add('growth', 'стили', (r) => {
    const l = r.styles.list;
    l.push({ ...l[0] });
    delete l[1].name;
    l[2].from = { kinds: ['banana'] };
    r.styles.points.strike = 0;
    r.styles.decay = 2;
    r.styles.minPoints = -1;
    r.styles.own.mul = 0.5;
    r.styles.spread.free = 0.5;
  });
  add('growth', 'тело и герой', (r) => {
    r.body.share = -1;
    r.body.defense.parried = -1;
    r.body.levelXp = [0, 5, 5];
    delete r.body.stamina;
    r.hero.levelXp = [1, 2];
  });
  add('growth', 'пусто', clear);
  return out;
}
