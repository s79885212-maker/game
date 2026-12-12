// Сборка книги блоков из data/magic/*.json и проверка данных.
// Чистый модуль без Node API: работает и в Node, и в браузере.
// Ошибки здесь — ошибки данных (их чинит геймдизайнер), поэтому бросаются исключением со списком всех проблем.

import type { Block, BlockBook, FailureKind, MagicRules, MagicWorld, Material, Stage, StabilityRules } from './types.ts';

export const MAGIC_FILES = { blocks: 'blocks.json', rules: 'rules.json', materials: 'materials.json', stability: 'stability.json' } as const;

export interface RawMagic {
  blocks: any;
  rules: any;
  materials: any;
  stability: any;
}

const STAGES: readonly Stage[] = ['energy', 'object', 'phenomenon', 'direction', 'amplifier', 'modifier', 'condition'];
const MOTIONS = ['thrown', 'pulled', 'held', 'spun', 'blinked'];
/** Ступени свойства (решение М0 №4). */
export const PROP_MIN = -2;
export const PROP_MAX = 2;

/** Обязательные поля-строки по ступеням и допустимые значения (null — любая непустая строка). */
const FIELDS: Partial<Record<Stage, Record<string, readonly string[] | null>>> = {
  energy: { source: ['pure', 'natural'], aspect: null },
  object: { kind: ['material', 'shape', 'state', 'world'] },
  phenomenon: { group: ['motion', 'property', 'existence', 'life'] },
  direction: { aim: ['self', 'forward', 'chosen', 'weapon'] },
  amplifier: { affects: null, weakName: null },
  modifier: { adds: null },
  condition: { kind: null },
};

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Свойства — известные ключи, целые ступени от −2 до +2. delta — для сдвигов (тоже в пределах ±4). */
function checkProps(props: unknown, known: Record<string, unknown>, where: string, problems: string[], delta = false): void {
  if (!isObj(props)) {
    problems.push(`${where}: свойства — объект { свойство: ступень }`);
    return;
  }
  const lim = delta ? PROP_MAX - PROP_MIN : PROP_MAX;
  for (const [k, v] of Object.entries(props)) {
    if (!(k in known)) problems.push(`${where}: свойства «${k}» нет в materials.json → props`);
    else if (!Number.isInteger(v) || Math.abs(v as number) > lim) problems.push(`${where}: ${k} — целое от ${-lim} до ${lim}`);
  }
}

function checkWorld(raw: any, problems: string[]): MagicWorld {
  const props = isObj(raw?.props) ? raw.props : {};
  if (!Object.keys(props).length) problems.push('materials.json: нет props');
  for (const [k, p] of Object.entries<any>(props)) {
    if (typeof p?.name !== 'string' || !Array.isArray(p.low) || p.low.length !== 2 || !Array.isArray(p.high) || p.high.length !== 2) {
      problems.push(`materials.json, свойство ${k}: нужны name, low [2 слова], high [2 слова]`);
    }
  }

  const materials = new Map<string, Material>();
  const list: any[] = Array.isArray(raw?.materials) ? raw.materials : [];
  for (const m of list) {
    const where = `materials.json, ${m?.id ?? '?'}`;
    if (typeof m?.id !== 'string' || !m.id) {
      problems.push(`${where}: нет id`);
      continue;
    }
    if (materials.has(m.id)) problems.push(`${where}: такой id уже есть`);
    if (typeof m.name !== 'string' || !m.name) problems.push(`${where}: нет name`);
    checkProps(m.props, props, where, problems);
    if (!Array.isArray(m.responses)) problems.push(`${where}: responses — список (можно пустой)`);
    materials.set(m.id, { ...m, responses: Array.isArray(m.responses) ? m.responses : [] });
  }
  if (!materials.has('nothing')) problems.push('materials.json: нужно вещество nothing — «исчезло»');

  for (const m of materials.values()) {
    m.responses.forEach((r: any, i) => {
      const where = `materials.json, ${m.id}, ответ ${i + 1}`;
      if (!isObj(r?.when) || !Object.keys(r.when).length) problems.push(`${where}: when — { свойство: { min/max } }`);
      else {
        for (const [k, c] of Object.entries<any>(r.when)) {
          if (!(k in props)) problems.push(`${where}: свойства «${k}» нет`);
          if (!isObj(c) || (!isNum(c.min) && !isNum(c.max))) problems.push(`${where}: у ${k} нужен min или max`);
        }
      }
      if (r.becomes !== undefined && !materials.has(r.becomes)) problems.push(`${where}: вещества «${r.becomes}» нет`);
      if (r.becomes === undefined && !r.adds && !r.removes) problems.push(`${where}: нужен becomes, adds или removes`);
      if (typeof r.text !== 'string' || !r.text) problems.push(`${where}: нет text`);
    });
  }

  const aspects = isObj(raw?.aspects) ? raw.aspects : {};
  for (const [k, a] of Object.entries<any>(aspects)) {
    if (!materials.has(a?.material)) problems.push(`materials.json, аспект ${k}: вещества «${a?.material}» нет`);
    if (typeof a?.natural !== 'boolean') problems.push(`materials.json, аспект ${k}: natural — true или false (встречается ли в природе)`);
    if (a?.affinity !== undefined && !Array.isArray(a.affinity)) problems.push(`materials.json, аспект ${k}: affinity — список явлений`);
    checkProps(a?.adds ?? {}, props, `materials.json, аспект ${k}`, problems, true);
  }

  const mixes = Array.isArray(raw?.mixes) ? raw.mixes : [];
  mixes.forEach((x: any, i: number) => {
    const where = `materials.json, смесь ${i + 1}`;
    if (!Array.isArray(x?.of) || x.of.length !== 2 || !x.of.every((id: string) => materials.has(id))) {
      problems.push(`${where}: of — два известных вещества`);
    }
    if (!materials.has(x?.makes)) problems.push(`${where}: вещества «${x?.makes}» нет`);
    if (x?.adds !== undefined) checkProps(x.adds, props, where, problems, true);
  });

  const carry = Array.isArray(raw?.carry) ? raw.carry : [];
  for (const k of carry) if (!(k in props)) problems.push(`materials.json, carry: свойства «${k}» нет`);

  const states: Record<string, string> = isObj(raw?.states) ? raw.states : {};
  for (const m of materials.values()) {
    for (const r of m.responses) {
      for (const s of [r.adds, r.removes]) if (s && !(s in states)) problems.push(`materials.json, ${m.id}: состояния «${s}» нет в states`);
    }
  }

  return { props, materials, aspects, mixes, carry, states };
}

export function createBlockBook(raw: RawMagic): BlockBook {
  const problems: string[] = [];
  const world = checkWorld(raw.materials, problems);

  const list: any[] = Array.isArray(raw.blocks?.blocks) ? raw.blocks.blocks : [];
  if (!list.length) problems.push('blocks.json: нет списка blocks');

  const blocks: Block[] = [];
  const byId = new Map<string, Block>();
  list.forEach((item, code) => {
    const where = `blocks.json, ${item?.id ?? `запись ${code + 1}`}`;
    if (typeof item?.id !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(item.id)) {
      problems.push(`${where}: id — заглавные латинские буквы, цифры и _`);
      return;
    }
    if (byId.has(item.id)) problems.push(`${where}: такой id уже есть`);
    if (!STAGES.includes(item.stage)) problems.push(`${where}: stage — одно из ${STAGES.join(', ')}`);
    if (typeof item.name !== 'string' || !item.name) problems.push(`${where}: нет name`);
    if (typeof item.text !== 'string' || !item.text) problems.push(`${where}: нет text`);
    if (!isNum(item.cost) || item.cost < 0) problems.push(`${where}: cost — число ≥ 0`);
    for (const [field, allowed] of Object.entries(FIELDS[item.stage as Stage] ?? {})) {
      const v = item[field];
      if (typeof v !== 'string' || !v) problems.push(`${where}: нет ${field}`);
      else if (allowed && !allowed.includes(v)) problems.push(`${where}: ${field} — одно из ${allowed.join(', ')}`);
    }
    // Связи с миром.
    if (item.stage === 'energy' && !(item.aspect in world.aspects)) problems.push(`${where}: аспекта «${item.aspect}» нет в materials.json → aspects`);
    // Природная энергия берётся из мира — только то, что в нём встречается (vision §3).
    if (item.stage === 'energy' && item.source === 'natural' && world.aspects[item.aspect]?.natural === false) {
      problems.push(`${where}: природная энергия аспекта «${item.aspect}» невозможна — его нет в природе (сделайте её чистой)`);
    }
    if (item.stage === 'object' && item.kind === 'material' && !world.materials.has(item.material)) {
      problems.push(`${where}: material — вещество из materials.json`);
    }
    if (item.stage === 'object' && item.kind === 'shape' && (typeof item.shape !== 'string' || !item.shape)) problems.push(`${where}: нет shape`);
    if (item.stage === 'condition') {
      if (!isNum(item.metMul) || item.metMul <= 0) problems.push(`${where}: metMul — число > 0`);
      if (!isNum(item.missMul) || item.missMul <= 0) problems.push(`${where}: missMul — число > 0: несработавшее условие ослабляет, но не до нуля`);
      if (item.requires !== undefined) {
        if (!isObj(item.requires)) problems.push(`${where}: requires — { свойство: { min/max } }`);
        else for (const k of Object.keys(item.requires)) if (!(k in world.props)) problems.push(`${where}: свойства «${k}» нет`);
      }
    }
    if (item.stage === 'phenomenon') {
      const e = item.effect;
      if (!isObj(e) || (!e.props && !e.motion && !e.adds)) problems.push(`${where}: effect — props, motion или adds`);
      else {
        if (e.props !== undefined) checkProps(e.props, world.props, where, problems, true);
        if (e.motion !== undefined && !MOTIONS.includes(e.motion)) problems.push(`${where}: motion — одно из ${MOTIONS.join(', ')}`);
      }
    }
    for (const s of [item.stage === 'modifier' ? item.adds : undefined, item.stage === 'phenomenon' ? item.effect?.adds : undefined]) {
      if (s && !(s in world.states)) problems.push(`${where}: состояния «${s}» нет в materials.json → states`);
    }
    if (item.high !== undefined && typeof item.high !== 'boolean') problems.push(`${where}: high — true или нет поля`);
    const block = { ...item, code } as Block;
    blocks.push(block);
    byId.set(block.id, block);
  });

  const rules = raw.rules as MagicRules;
  const m = rules?.mana;
  if (!m || !isNum(m.min) || !isNum(m.max) || !isNum(m.default) || m.min <= 0 || m.min > m.default || m.default > m.max) {
    problems.push('rules.json: mana — числа 0 < min ≤ default ≤ max');
  }
  const l = rules?.levels;
  if (!l || !Number.isInteger(l.min) || !Number.isInteger(l.max) || l.min >= 0 || l.max <= 0) {
    problems.push('rules.json: levels — целые min < 0 < max');
  }
  const env = rules?.environment;
  if (!env || !['pureBasePowerMul', 'pureNearPowerMul', 'naturalNearCostMul', 'naturalAbsentCostMul'].every((k) => isNum(env[k]) && env[k] > 0)) {
    problems.push('rules.json: environment — pureBasePowerMul, pureNearPowerMul, naturalNearCostMul, naturalAbsentCostMul > 0');
  }
  for (const [k, a] of Object.entries(world.aspects)) {
    for (const id of a.affinity ?? []) if (byId.get(id)?.stage !== 'phenomenon') problems.push(`materials.json, аспект ${k}: affinity — «${id}» не явление`);
  }
  const need = (path: string, ok: (v: number) => boolean, what: string) => {
    const v = path.split('.').reduce<any>((o, k) => o?.[k], rules);
    if (!isNum(v) || !ok(v)) problems.push(`rules.json: ${path} — ${what}`);
  };
  need('power.base', (v) => v > 0, 'число > 0');
  need('power.manaExp', (v) => v > 0 && v <= 1, 'от 0 до 1 (больше маны — сильнее, но с отдачей)');
  need('power.perLevel', (v) => v > 0, 'число > 0');
  need('power.weakFloor', (v) => v > 0 && v < 1, 'от 0 до 1');
  need('power.affinityMul', (v) => v >= 1, 'число ≥ 1');
  need('scale.perLevel', (v) => v > 0, 'число > 0');
  need('scale.floor', (v) => v > 0 && v < 1, 'от 0 до 1');
  need('cost.pureCreateMul', (v) => v >= 1, 'число ≥ 1');
  need('cost.weakenDiscountPerLevel', (v) => v >= 0 && v < 1, 'от 0 до 1');
  need('cost.maxDiscount', (v) => v >= 0 && v < 1, 'от 0 до 1');
  need('mastery.powerBonus', (v) => v >= 0, 'число ≥ 0');
  need('mastery.costDiscount', (v) => v >= 0 && v < 1, 'от 0 до 1');
  need('mastery.speedBonus', (v) => v >= 0 && v < 1, 'от 0 до 1');
  need('castTime.base', (v) => v >= 0, 'число ≥ 0');
  need('castTime.perBlock', (v) => v >= 0, 'число ≥ 0');

  const stability = checkStability(raw.stability, problems);

  for (const stage of ['energy', 'object', 'phenomenon', 'direction'] as const) {
    if (!blocks.some((b) => b.stage === stage)) problems.push(`blocks.json: нет ни одного блока ступени ${stage}`);
  }

  if (problems.length) throw new Error(`Ошибки в data/magic:\n- ${problems.join('\n- ')}`);
  return { blocks, byId, rules, world, stability };
}

const FAILURE_NEEDS = ['thing', 'direction', 'created'];

function checkStability(raw: any, problems: string[]): { penalties: StabilityRules; failures: FailureKind[] } {
  const p = raw?.penalties ?? {};
  for (const k of ['freeBlocks', 'perBlock', 'perPositiveLevel', 'perNegativeLevel', 'unmastered', 'weakMage', 'pureAbsent', 'perExtraManaStep', 'perWorldPhenomenon']) {
    if (!isNum(p[k])) problems.push(`stability.json: penalties.${k} — число`);
  }
  if (isNum(p.perNegativeLevel) && p.perNegativeLevel > 0) problems.push('stability.json: perNegativeLevel ≤ 0 — минус стабилизирует');
  if (!isObj(p.oddities)) problems.push('stability.json: penalties.oddities — { код: штраф }');
  if (!(p.high?.minLevel >= 0) || !isNum(p.high?.perLevelBelow)) problems.push('stability.json: penalties.high — { minLevel, perLevelBelow }');
  if (!(p.hands?.busy >= 0)) problems.push('stability.json: penalties.hands — { busy ≥ 0 } (обе руки заняты оружием)');
  const failures: FailureKind[] = Array.isArray(raw?.failures) ? raw.failures : [];
  if (!failures.length) problems.push('stability.json: нет failures');
  if (!failures.some((f) => Array.isArray(f.needs) && f.needs.length === 0)) problems.push('stability.json: нужен хотя бы один сбой без needs — он подходит любому заклинанию');
  failures.forEach((f: any, i) => {
    const where = `stability.json, сбой ${f?.id ?? i + 1}`;
    if (typeof f?.id !== 'string' || typeof f.name !== 'string' || typeof f.text !== 'string') problems.push(`${where}: нужны id, name, text`);
    if (!isNum(f?.weight) || f.weight <= 0) problems.push(`${where}: weight > 0`);
    if (!isNum(f?.powerMul) || f.powerMul < 0) problems.push(`${where}: powerMul ≥ 0`);
    if (f?.costMul !== undefined && (!isNum(f.costMul) || f.costMul < 1)) problems.push(`${where}: costMul ≥ 1`);
    if (!Array.isArray(f?.needs) || f.needs.some((n: string) => !FAILURE_NEEDS.includes(n))) problems.push(`${where}: needs — из ${FAILURE_NEEDS.join(', ')}`);
  });
  return { penalties: p as StabilityRules, failures };
}
