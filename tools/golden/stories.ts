// Golden: длинные случайные истории — всё, что копится со временем: мастерство заклинаний, мастерство оружия,
// стиль и тело, запас маны, знания мага. Шаги выбирает генератор по seed; в файл пишутся вход и ответ каждого шага.

import {
  addBodyXp, allKnowledge, bodyStats, castAsMage, createArmsMastery, createCaster, defenseXp, experiment, fingerprint, heroStats, howToGet,
  learnBoost, mageStats, newGrowth, newKnowledge, newMage, peek, practice, readySpell, recordStyle, rng, spellMastery, styleFor, styleProfile,
  unknownBlocks, visit,
} from '../../src/spell/index.ts';
import type { HitRecord, HitTarget, LearningRules, MagicKit, PracticeCase, StyleAction } from '../../src/spell/index.ts';

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));

export function dice(seed: number) {
  const rand = rng(seed);
  return {
    rand,
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)],
    chance: (p: number) => rand() < p,
    int: (n: number) => Math.floor(rand() * n),
  };
}

export const fingerprints = (kit: MagicKit, chains: string[]) => chains.map((chain) => ({ chain, fingerprint: fingerprint(chain, kit.book) }));

/** Мастерство: маги с разным талантом, разные места и цели, учителя, спам, пустота, множитель стиля. */
export function masteryStories(kit: MagicKit) {
  const chains = [
    'MOIST:15-WATER-ORB-COOL-THROW-FORWARD', 'MOIST:30-WATER-ORB-COOL-THROW-FORWARD', 'FLAME-ORB-THROW-POWER:1-CHOSEN',
    'flame orb throw power chosen', 'TIME-STOP-SELF', 'BANANA-3',
  ];
  return [undefined, 0.5, 1.4, 9].map((talent, n) => {
    const d = dice(100 + n);
    const state = newMage(kit.mastery, talent);
    const steps = Array.from({ length: 160 }, (_, i) => {
      // Сначала одно заклинание (успевает вырасти), потом разные.
      const chain = chains[d.int(i < 90 ? 2 : chains.length)];
      const c: PracticeCase = d.chance(0.35)
        ? { place: 'полигон', target: 'манекен' }
        : { place: d.pick(['мост', 'болото', 'лес', 'пустота']), target: d.pick(['волк', 'река', 'себя', 'маг']) };
      if (d.chance(0.5)) c.difficulty = d.int(6);
      if (d.chance(0.25)) c.teacher = d.pick(['master', 'book', 'никто']);
      if (d.chance(0.08)) c.empty = true;
      if (d.chance(0.3)) c.boost = { mul: d.pick([1, 1.3, 0.85]), text: d.pick(['', 'свой стиль']) };
      const report = practice(state, chain, c, kit.book, kit.mastery);
      const cast = i % 10 === 0 ? castAsMage(chain, state, kit.book, kit.mastery, { seed: i }) : null;
      return {
        chain,
        case: c,
        report,
        stats: mageStats(state, kit.mastery),
        spell: spellMastery(state, chain, kit.book, kit.mastery),
        cast: cast && { seed: i, cost: cast.cost, power: cast.power, stability: cast.stability, failure: cast.failure?.kind.id },
      };
    });
    return { talent, steps, state: copy(state) };
  });
}

/** Мастерство видов оружия: с нуля и из сохранения. */
export function armsStories(kit: MagicKit) {
  const kinds = kit.kinds.map((k) => k.id);
  const save = { xp: { [kinds[0]]: 59.5 }, recent: { [kinds[0]]: ['enemy:волк:slash', 'enemy:волк:slash'] } };
  return [null, save].map((saved, n) => {
    const d = dice(200 + n);
    const arms = createArmsMastery(kit.armsMastery, saved);
    const steps = Array.from({ length: 220 }, () => {
      const kind = d.chance(0.6) ? kinds[0] : d.pick(kinds);
      const hits: HitRecord[] = Array.from({ length: d.int(4) }, () => ({
        target: d.pick<HitTarget>(['enemy', 'enemy', 'dummy', 'object', 'air']),
        what: d.pick(['волк', 'маг', 'столб']),
        move: d.pick(['slash', 'thrust']),
      }));
      const boost = d.chance(0.3) ? { mul: d.pick([1.3, 0.85, 2]), text: '' } : undefined;
      return { kind, hits, boost, report: arms.record(kind, hits, boost), xp: arms.xp(kind), next: arms.next(kind), bonus: arms.bonus(kind) };
    });
    return { saved, steps, state: arms.toJSON() };
  });
}

/** Стиль, тело и общий уровень: увлечённый магией, смешанный и «всему сразу». */
export function growthStories(kit: MagicKit) {
  const g = kit.growth;
  const actions: StyleAction[] = [{ spell: true }, { defense: true }, { kind: 'нет такого' }, ...kit.kinds.map((k) => ({ kind: k.id }))];
  const styles = actions.map((action) => ({ action, style: styleFor(g, action)?.id ?? null }));
  const known = actions.filter((a) => styleFor(g, a));
  const pointsOf = (a: StyleAction) => ('spell' in a ? g.styles.points.spell : 'defense' in a ? g.styles.points.defense : g.styles.points.strike);
  const stories = [0.9, 0.4, 0].map((focus, n) => {
    const d = dice(300 + n);
    const state = newGrowth();
    const steps = Array.from({ length: 150 }, (_, i) => {
      const action = d.chance(focus) ? actions[0] : d.pick(known);
      const style = styleFor(g, action)!.id;
      const points = pointsOf(action);
      recordStyle(state, g, style, points);
      const talent = d.pick([1, 1, 1.4, 0.5]);
      const boostStyle = d.chance(0.1) ? null : style;
      const boost = learnBoost(state, g, boostStyle, talent);
      const outcome = d.pick(['dodged', 'blocked', 'parried', 'broken', 'hit']);
      const base = defenseXp(g, outcome);
      const xp = base * boost.mul * 3;
      const body = addBodyXp(state, g, xp);
      const mageXp = i * 7.5;
      return {
        style, points, talent, boostStyle, boost, outcome, base, xp, body,
        profile: styleProfile(state, g),
        stats: bodyStats(state, g, 100),
        mageXp,
        hero: heroStats(mageXp, state, g),
      };
    });
    return { steps, state: copy(state) };
  });
  return { styles, stories };
}

/** Запас маны: касты, паузы, форма с перезарядкой, рост запаса, сброс. Infinity в JSON — null. */
export function casterStory(kit: MagicKit) {
  const d = dice(400);
  const pool = kit.pool(1, 5);
  const caster = createCaster(pool);
  let now = 0;
  const steps = Array.from({ length: 200 }, () => {
    now = Math.round((now + d.rand() * 2) * 1000) / 1000;
    const cost = { cost: Math.round(d.rand() * 700) / 10, form: d.pick([null, 'orb', 'wall']), cooldown: d.pick([0, 1.5, 4]) };
    const check = caster.check(cost, now);
    if (check.ok) caster.spend(cost, now);
    const setMax = d.chance(0.05) ? 30 + d.int(80) : null;
    if (setMax !== null) caster.setMax(setMax, now);
    const reset = d.chance(0.02);
    if (reset) caster.reset();
    return { now, cost, check, setMax, reset, max: caster.max, energy: caster.energy(now), later: caster.energy(now + 3), cooldowns: caster.cooldowns(now) };
  });
  return { pool, steps };
}

/** Знания: точки, враги-маги, опыты; что неизвестно и как получить. */
export function knowledgeStories(kit: MagicKit, rules: LearningRules) {
  const { book } = kit;
  const points = [...rules.teach.list, ...rules.find.list].map((g) => g.point);
  const enemies = [...rules.peek.list.map((p) => p.enemy), 'wolf'];
  const peekable = rules.peek.list.flatMap((p) => p.blocks);
  const chains = rules.ready.list.map((r) => r.chain);
  const reactions = kit.reactions.map((r) => r.id);
  const materials = [...book.world.materials.keys()];
  const phenomena = book.blocks.filter((b) => b.stage === 'phenomenon').map((b) => b.id);
  const stories = [1, 2, 3].map((n) => {
    const d = dice(500 + n);
    const k = newKnowledge(rules);
    const some = (xs: string[]) => Array.from({ length: d.int(3) }, () => d.pick(xs));
    const steps = Array.from({ length: 120 }, () => {
      const what = d.pick(['visit', 'peek', 'experiment', 'experiment']);
      const chain = d.pick(chains);
      const unknown = unknownBlocks(k, chain, book);
      if (what === 'visit') {
        const point = d.pick([...points, 'нет такой']);
        return { what, chain, unknown, point, learned: visit(k, point, rules) };
      }
      if (what === 'peek') {
        const enemy = d.pick(enemies);
        const seen = Array.from({ length: 3 }, () => d.pick([...peekable, 'ORB'])).join('-');
        return { what, chain, unknown, enemy, seen, learned: peek(k, enemy, seen, rules) };
      }
      const facts = { made: some(materials), used: some(phenomena), reactions: some(reactions) };
      return { what, chain, unknown, facts, learned: experiment(k, facts, rules) };
    });
    const ready = rules.ready.list.map((r) => ({ id: r.id, chain: readySpell(k, r.id, rules)?.chain ?? null }));
    return { steps, ready, state: copy(k) };
  });
  const how = book.blocks.map((b) => ({ block: b.id, how: howToGet(b.id, rules, (p) => `точка ${p}`, (e) => `враг ${e}`) }));
  return { start: newKnowledge(rules), all: allKnowledge(rules, book), stories, how };
}
