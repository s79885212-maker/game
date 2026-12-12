// Испорченные данные магии для golden: каждая порча — одна ошибка геймдизайнера.
// C#-проверка данных должна найти те же проблемы теми же словами.

import type { RawMagic } from '../../src/spell/index.ts';

export interface BookCase {
  name: string;
  raw: RawMagic;
}

const clone = (raw: RawMagic): RawMagic => JSON.parse(JSON.stringify(raw));

/** Порча: копия данных, изменённая функцией. */
function spoil(raw: RawMagic, name: string, change: (r: any) => void): BookCase {
  const r = clone(raw);
  change(r);
  return { name, raw: r };
}

const block = (r: any, id: string) => r.blocks.blocks.find((b: any) => b.id === id);
const firstOf = (r: any, stage: string) => r.blocks.blocks.find((b: any) => b.stage === stage);

export function bookCases(raw: RawMagic): BookCase[] {
  const s = (name: string, change: (r: any) => void) => spoil(raw, name, change);
  return [
    { name: 'данные как есть', raw: clone(raw) },
    {
      name: 'тест: ошибки собираются списком',
      raw: {
        blocks: { blocks: [{ id: 'X', name: 'Икс', stage: 'energy', cost: 1, text: 'т' }, { id: 'X', stage: 'magic' }] },
        rules: { mana: { default: 10, min: 1, max: 100 }, levels: { min: -3, max: 3 } },
        materials: { props: { temp: { name: 'Т', low: ['a', 'b'], high: ['c', 'd'] } }, materials: [{ id: 'nothing', name: 'Н', props: {}, responses: [] }] },
        stability: undefined,
      },
    },
    s('id блока строчными', (r) => (firstOf(r, 'object').id = 'orb')),
    s('id блока повторяется', (r) => r.blocks.blocks.push({ ...r.blocks.blocks[0] })),
    s('нет name и text, cost < 0', (r) => {
      const b = firstOf(r, 'direction');
      delete b.name;
      b.text = '';
      b.cost = -1;
    }),
    s('энергия: неизвестный аспект', (r) => (firstOf(r, 'energy').aspect = 'banana')),
    s('энергия: природная из неприродного аспекта', (r) => {
      const aspect = Object.keys(r.materials.aspects).find((k) => r.materials.aspects[k].natural === false);
      const b = r.blocks.blocks.find((x: any) => x.stage === 'energy' && x.source === 'natural');
      b.aspect = aspect;
    }),
    s('энергия: source не из списка', (r) => (firstOf(r, 'energy').source = 'magic')),
    s('объект: неизвестное вещество', (r) => (block(r, 'WATER').material = 'banana')),
    s('объект: форма без shape', (r) => delete block(r, 'ORB').shape),
    s('явление: пустой effect', (r) => (firstOf(r, 'phenomenon').effect = {})),
    s('явление: странное движение и сдвиг 9', (r) => (firstOf(r, 'phenomenon').effect = { motion: 'dance', props: { temperature: 9, banana: 1 } })),
    s('явление: неизвестное состояние', (r) => (firstOf(r, 'phenomenon').effect = { adds: 'banana' })),
    s('модификатор: неизвестное состояние', (r) => (firstOf(r, 'modifier').adds = 'banana')),
    s('условие: ставка 0 и неизвестное свойство', (r) => {
      const c = block(r, 'IF_WET');
      c.missMul = 0;
      c.metMul = 'x';
      c.requires = { banana: { min: 1 } };
    }),
    s('high — не true/false', (r) => (firstOf(r, 'phenomenon').high = 'да')),
    s('нет ни одного направления', (r) => (r.blocks.blocks = r.blocks.blocks.filter((b: any) => b.stage !== 'direction'))),
    s('вещества: нет nothing, повтор id, свойство 3', (r) => {
      r.materials.materials = r.materials.materials.filter((m: any) => m.id !== 'nothing');
      r.materials.materials.push({ id: 'water', name: '', props: { temperature: 3, banana: 1 }, responses: 'нет' });
    }),
    s('вещества: ответ в неизвестное вещество и состояние', (r) => {
      const m = r.materials.materials.find((x: any) => x.responses.length);
      m.responses.push({ when: { banana: {} }, becomes: 'banana', adds: 'banana_state', text: '' });
      m.responses.push({ when: {}, text: 'т' });
    }),
    s('свойство без слов', (r) => {
      const k = Object.keys(r.materials.props)[0];
      r.materials.props[k].low = ['один'];
    }),
    s('аспект: неизвестное вещество, natural не boolean, affinity не явление', (r) => {
      const k = Object.keys(r.materials.aspects)[0];
      r.materials.aspects[k].material = 'banana';
      r.materials.aspects[k].natural = 'да';
      r.materials.aspects[k].affinity = ['ORB'];
      r.materials.aspects[k].adds = { temperature: 7 };
    }),
    s('смесь: неизвестные вещества', (r) => r.materials.mixes.push({ of: ['water'], makes: 'banana', adds: { banana: 1 } })),
    s('carry: неизвестное свойство', (r) => r.materials.carry.push('banana')),
    s('rules: мана и ступени', (r) => {
      r.rules.mana.default = 1000;
      r.rules.levels = { min: 1, max: 3 };
      delete r.rules.environment.pureNearPowerMul;
    }),
    s('rules: сила, размер, цена, время', (r) => {
      r.rules.power.manaExp = 2;
      r.rules.power.weakFloor = 'x';
      delete r.rules.scale;
      r.rules.cost.maxDiscount = 1;
      r.rules.mastery.speedBonus = -0.1;
      r.rules.castTime.perBlock = -1;
    }),
    s('stability: штрафы', (r) => {
      r.stability.penalties.perNegativeLevel = 0.1;
      delete r.stability.penalties.perBlock;
      r.stability.penalties.oddities = [];
      delete r.stability.penalties.high;
      r.stability.penalties.hands = { busy: -1 };
    }),
    s('stability: сбои', (r) => {
      r.stability.failures = r.stability.failures.filter((f: any) => f.needs.length > 0);
      r.stability.failures[0].weight = 0;
      r.stability.failures[0].costMul = 0.5;
      r.stability.failures[0].needs = ['banana'];
      delete r.stability.failures[1].text;
    }),
  ];
}
