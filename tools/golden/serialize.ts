// Результаты ядра магии → простой JSON для golden-файлов (сверка TypeScript ↔ C#).
// Блоки пишутся по id, а не целиком: C# находит их в своей книге блоков.
// Тот же вид строит C# в тестах (engine/dotnet/OpenFW.Core.Tests/GoldenView.cs) — поля менять вместе.

import { describeSteps } from '../../src/spell/index.ts';
import type { ParsedSpell, Placed, SpellCast, SpellRun, Step } from '../../src/spell/index.ts';

/** Блок в цепочке: id, место и число (если есть). */
export function placedJson(p: Placed) {
  return p.amount === undefined ? { id: p.block.id, index: p.index } : { id: p.block.id, index: p.index, amount: p.amount };
}

function stepJson(s: Step) {
  switch (s.kind) {
    case 'energy':
      return { kind: s.kind, energy: placedJson(s.energy) };
    case 'object':
      return { kind: s.kind, objects: s.objects.map(placedJson), modifiers: s.modifiers.map(placedJson) };
    case 'phenomenon':
      return { kind: s.kind, phenomenon: placedJson(s.phenomenon), amplifiers: s.amplifiers.map(placedJson) };
    case 'direction':
      return { kind: s.kind, direction: placedJson(s.direction) };
  }
}

/** Разбор: шаги, условия, мана, странности и шаги словами. */
export function parsedJson(s: ParsedSpell) {
  return {
    text: s.text,
    canonical: s.canonical,
    placed: s.placed.map(placedJson),
    steps: s.steps.map(stepJson),
    conditions: s.conditions.map(placedJson),
    mana: s.mana,
    oddities: s.oddities,
    describe: describeSteps(s),
  };
}

/** Выполнение: энергия с окружением, вещи, события, странности (разбор + выполнение). */
export function runJson(r: SpellRun) {
  return {
    energy: r.energy.map((e) => ({ id: e.block.id, mana: e.mana, costMul: e.costMul, powerMul: e.powerMul })),
    things: r.things,
    events: r.events,
    oddities: r.oddities,
  };
}

/** Каст: цена, сила, явления, условие, стабильность, время, сбой. */
export function castJson(c: SpellCast) {
  return {
    cost: c.cost,
    costParts: c.costParts,
    power: c.power,
    powerParts: c.powerParts,
    phenomena: c.phenomena,
    condition: c.condition && { blocks: c.condition.blocks.map((b) => b.id), metMul: c.condition.metMul, missMul: c.condition.missMul },
    stability: c.stability,
    stabilityParts: c.stabilityParts,
    castTime: c.castTime,
    failChance: c.failChance,
    fizzled: c.fizzled,
    failure: c.failure && { kind: c.failure.kind.id, text: c.failure.text },
  };
}
