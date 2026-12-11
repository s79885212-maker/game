// Получение блоков и готовые заклинания (этап М8, vision §13, §15).
//
// Маг знает не все блоки: начинает с горстки, остальные находит в мире, учит у NPC, подсматривает
// у врагов-магов или открывает сам опытами. Своё заклинание можно собрать только из известных блоков.
// Готовые заклинания (для новичков, свитки, награды) кастуются и с неизвестными блоками — это «блоки на вырост»,
// но они слабее своих (штраф из learning.json). Собрал то же самое сам — штрафа нет.
// Всё — простые функции над состоянием-JSON (KnowledgeState), без времени и без Node API.

import { tokenize } from './parse.ts';
import type { BlockBook } from './types.ts';

interface Gift {
  point: string;
  blocks?: string[];
  ready?: string[];
  text: string;
}

export interface LearningRules {
  start: { blocks: string[]; ready: string[] };
  visitRadius: number;
  teach: { list: Gift[] };
  find: { list: Gift[] };
  peek: { times: number; list: { enemy: string; blocks: string[] }[] };
  discover: { list: { block: string; makes?: string; uses?: string; reaction?: string; times: number; text: string }[] };
  ready: {
    penalty: { powerMul: number; costMul: number; stability: number; text: string };
    list: { id: string; name: string; chain: string }[];
  };
}

/** Что маг знает. Простой JSON — кладётся в сохранение как есть. */
export interface KnowledgeState {
  blocks: string[];
  ready: string[];
  /** Точки, где уже учился или нашёл (второй раз ничего не даёт). */
  visited: string[];
  /** Сколько раз видел блок в заклинаниях врагов (подсмотреть). */
  peeks: Record<string, number>;
  /** Счётчики опытов (открыть самому): по номеру правила discover. */
  tries: Record<string, number>;
}

/** Что маг только что узнал — для сообщений. */
export interface Learned {
  blocks: string[];
  ready: string[];
  text: string[];
}

/** Что случилось при касте — для опытов. */
export interface CastFacts {
  /** Вещества, которые получились. */
  made: string[];
  /** Явления заклинания (id блоков). */
  used: string[];
  /** Реакции с миром (id из reactions.json). */
  reactions: string[];
}

/** Проверяет learning.json: блоки, точки, враги, готовые заклинания. */
export function createLearningRules(raw: any, book: BlockBook, known: { points: Iterable<string>; enemies: Iterable<string> }): LearningRules {
  const problems: string[] = [];
  const points = new Set(known.points);
  const enemies = new Set(known.enemies);
  const readyIds = new Set<string>((raw?.ready?.list ?? []).map((r: { id: string }) => r.id));
  const block = (id: string, where: string) => book.byId.has(id) || problems.push(`${where}: нет блока «${id}» в blocks.json`);
  const ready = (id: string, where: string) => readyIds.has(id) || problems.push(`${where}: нет готового заклинания «${id}» в ready.list`);
  (raw?.start?.blocks ?? []).forEach((b: string) => block(b, 'start.blocks'));
  (raw?.start?.ready ?? []).forEach((r: string) => ready(r, 'start.ready'));
  if (!(raw?.start?.blocks ?? []).some((b: string) => book.byId.get(b)?.stage === 'energy')) problems.push('start.blocks: нужна хотя бы одна энергия');
  if (!(raw?.visitRadius > 0)) problems.push('visitRadius: > 0');
  for (const kind of ['teach', 'find'] as const) {
    for (const g of raw?.[kind]?.list ?? []) {
      if (!points.has(g.point)) problems.push(`${kind}: нет точки «${g.point}» в area.json`);
      (g.blocks ?? []).forEach((b: string) => block(b, `${kind} ${g.point}`));
      (g.ready ?? []).forEach((r: string) => ready(r, `${kind} ${g.point}`));
      if (!g.text) problems.push(`${kind} ${g.point}: нужен text`);
    }
  }
  if (!(raw?.peek?.times >= 1)) problems.push('peek.times: ≥ 1');
  for (const p of raw?.peek?.list ?? []) {
    if (!enemies.has(p.enemy)) problems.push(`peek: нет врага «${p.enemy}» в combat.json`);
    p.blocks.forEach((b: string) => block(b, `peek ${p.enemy}`));
  }
  for (const d of raw?.discover?.list ?? []) {
    block(d.block, 'discover');
    if ([d.makes, d.uses, d.reaction].filter(Boolean).length !== 1) problems.push(`discover ${d.block}: ровно одно из makes, uses, reaction`);
    if (d.makes && !book.world.materials.has(d.makes)) problems.push(`discover ${d.block}: нет вещества «${d.makes}»`);
    if (d.uses && book.byId.get(d.uses)?.stage !== 'phenomenon') problems.push(`discover ${d.block}: «${d.uses}» — не явление`);
    if (!(d.times >= 1)) problems.push(`discover ${d.block}: times ≥ 1`);
  }
  const pen = raw?.ready?.penalty;
  if (!(pen?.powerMul > 0 && pen.powerMul <= 1)) problems.push('ready.penalty.powerMul: от 0 до 1 (готовое слабее своего)');
  if (!(pen?.costMul >= 1)) problems.push('ready.penalty.costMul: ≥ 1');
  if (!(pen?.stability >= 0 && pen.stability < 1)) problems.push('ready.penalty.stability: от 0 до 1');
  for (const r of raw?.ready?.list ?? []) {
    for (const t of tokenize(r.chain)) block(t.id, `ready ${r.id}`);
  }
  // Каждый блок должен откуда-то браться — иначе он мёртвый.
  const sources = new Set<string>([
    ...(raw?.start?.blocks ?? []),
    ...[...(raw?.teach?.list ?? []), ...(raw?.find?.list ?? [])].flatMap((g: Gift) => g.blocks ?? []),
    ...(raw?.peek?.list ?? []).flatMap((p: { blocks: string[] }) => p.blocks),
    ...(raw?.discover?.list ?? []).map((d: { block: string }) => d.block),
  ]);
  for (const b of book.blocks) if (!sources.has(b.id)) problems.push(`блок ${b.id}: его нигде не получить`);
  if (problems.length) throw new Error(`Ошибки в data/magic/learning.json:\n- ${problems.join('\n- ')}`);
  return raw as LearningRules;
}

export function newKnowledge(rules: LearningRules): KnowledgeState {
  return { blocks: [...rules.start.blocks], ready: [...rules.start.ready], visited: [], peeks: {}, tries: {} };
}

/** Всё сразу — для полигона, где опыты без прогресса. */
export function allKnowledge(rules: LearningRules, book: BlockBook): KnowledgeState {
  return { blocks: book.blocks.map((b) => b.id), ready: rules.ready.list.map((r) => r.id), visited: [], peeks: {}, tries: {} };
}

function learn(k: KnowledgeState, out: Learned, blocks: string[] = [], ready: string[] = [], text?: string) {
  const nb = blocks.filter((b) => !k.blocks.includes(b));
  const nr = ready.filter((r) => !k.ready.includes(r));
  k.blocks.push(...nb);
  k.ready.push(...nr);
  out.blocks.push(...nb);
  out.ready.push(...nr);
  if (text && (nb.length || nr.length)) out.text.push(text);
}

/** Маг пришёл к точке: учёба у NPC и находки. Второй раз — ничего. */
export function visit(k: KnowledgeState, point: string, rules: LearningRules): Learned {
  const out: Learned = { blocks: [], ready: [], text: [] };
  if (k.visited.includes(point)) return out;
  const gifts = [...rules.teach.list, ...rules.find.list].filter((g) => g.point === point);
  if (!gifts.length) return out;
  k.visited.push(point);
  for (const g of gifts) learn(k, out, g.blocks, g.ready, g.text);
  return out;
}

/** Враг-маг колдует: каждый блок из peek-списка, который есть в цепочке, засчитывается. */
export function peek(k: KnowledgeState, enemy: string, chain: string, rules: LearningRules): Learned {
  const out: Learned = { blocks: [], ready: [], text: [] };
  const ids = new Set(tokenize(chain).map((t) => t.id));
  for (const p of rules.peek.list.filter((x) => x.enemy === enemy)) {
    for (const b of p.blocks) {
      if (!ids.has(b) || k.blocks.includes(b)) continue;
      k.peeks[b] = (k.peeks[b] ?? 0) + 1;
      if (k.peeks[b] >= rules.peek.times) learn(k, out, [b], [], `Подсмотрено у врага: ${b}`);
    }
  }
  return out;
}

/** После каста: опыты, которые открывают блоки сами. */
export function experiment(k: KnowledgeState, facts: CastFacts, rules: LearningRules): Learned {
  const out: Learned = { blocks: [], ready: [], text: [] };
  rules.discover.list.forEach((d, i) => {
    if (k.blocks.includes(d.block)) return;
    const hit = (d.makes && facts.made.includes(d.makes)) || (d.uses && facts.used.includes(d.uses)) || (d.reaction && facts.reactions.includes(d.reaction));
    if (!hit) return;
    k.tries[i] = (k.tries[i] ?? 0) + 1;
    if (k.tries[i] >= d.times) learn(k, out, [d.block], [], d.text);
  });
  return out;
}

/** Каких блоков цепочки маг не знает — своё заклинание с ними не собрать. */
export function unknownBlocks(k: KnowledgeState, chain: string, book: BlockBook): string[] {
  return [...new Set(tokenize(chain).map((t) => t.id))].filter((id) => book.byId.has(id) && !k.blocks.includes(id));
}

/** Готовое заклинание по id, если маг его имеет. */
export function readySpell(k: KnowledgeState, id: string, rules: LearningRules) {
  return k.ready.includes(id) ? (rules.ready.list.find((r) => r.id === id) ?? null) : null;
}

/** Как получить блок — подсказка в гримуаре у закрытого блока. */
export function howToGet(block: string, rules: LearningRules, pointName: (id: string) => string, enemyName: (id: string) => string): string[] {
  const out: string[] = [];
  for (const g of rules.teach.list) if (g.blocks?.includes(block)) out.push(`научит: ${pointName(g.point)}`);
  for (const g of rules.find.list) if (g.blocks?.includes(block)) out.push(`найти: ${pointName(g.point)}`);
  for (const p of rules.peek.list) if (p.blocks.includes(block)) out.push(`подсмотреть: ${enemyName(p.enemy)} (${rules.peek.times} раза)`);
  for (const d of rules.discover.list) if (d.block === block) out.push(`открыть самому: ${d.text}`);
  return out;
}
