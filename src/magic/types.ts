// Типы ядра рунной магии. Ядро не зависит от движка: только данные и функции.

export type Category = 'energy' | 'object' | 'form' | 'amplifier' | 'action' | 'condition' | 'target';

interface RuneBase {
  id: string;
  name: string;
  cost: number;
  /** Порядковый номер руны в книге: «цепочка превращается в список номеров рун». */
  code: number;
}

export interface EnergyRune extends RuneBase {
  category: 'energy';
  tags: string[];
  color: string;
  particles: string;
}

export interface ObjectRune extends RuneBase {
  category: 'object';
  tags: string[];
  power: number;
}

export interface FormRune extends RuneBase {
  category: 'form';
  powerMul: number;
  targets: number;
  geometry: string;
}

export type ActionKind = 'harm' | 'support' | 'control' | 'special';

export interface ActionRune extends RuneBase {
  category: 'action';
  power: number;
  kind: ActionKind;
  motion: string;
  tags: string[];
  affinity: string[];
  conflicts: string[];
  /** Стороны цели, на которых действие ничего не делает (например, обмен местами с собой). */
  emptyOn?: TargetSide[];
}

export type TargetSide = 'self' | 'ally' | 'enemy' | 'any';

export interface TargetRune extends RuneBase {
  category: 'target';
  side: TargetSide;
  costMul: number;
  targetsMul: number;
}

/** Усилитель: меняет параметры всего заклинания. Любое поле необязательно. */
export interface AmplifierRune extends RuneBase {
  category: 'amplifier';
  powerMul?: number;
  targetsAdd?: number;
  castTimeMul?: number;
  costMul?: number;
  /** Смягчает побочные эффекты (rules.guardedBackfirePowerMul вместо backfirePowerMul). */
  guard?: boolean;
  /** Побочный эффект, который усилитель даёт всегда (цена за мощь). */
  backfire?: string;
  hint?: string;
}

export type ConditionKind = 'tag' | 'hp' | 'delay';

/** Условие: сила умножается на metMul, если условие выполнено, иначе на missMul. */
export interface ConditionRune extends RuneBase {
  category: 'condition';
  kind: ConditionKind;
  requires?: string[];
  hpBelow?: number;
  delay?: number;
  metMul: number;
  missMul: number;
}

export type Rune = EnergyRune | ObjectRune | FormRune | AmplifierRune | ActionRune | ConditionRune | TargetRune;

export interface Reaction {
  id: string;
  name: string;
  a: string;
  b: string;
  powerBonus: number;
  fx: string;
  adds: string[];
}

export interface Backfire {
  id: string;
  name: string;
  text: string;
}

export interface ConflictRule {
  tags: [string, string];
  backfire: string;
}

export interface Rules {
  capacity: number;
  maxActions: number;
  maxAmplifiers: number;
  baseCastTime: number;
  castTimePerRune: number;
  guardedBackfirePowerMul: number;
  masteryMaxDiscount: number;
  repeatCostMul: number;
  affinityMul: number;
  backfirePowerMul: number;
  scatterCostMul: number;
  echoPowerMul: number;
}

export interface RuneBook {
  all: Rune[];
  byId: Map<string, Rune>;
  energies: EnergyRune[];
  objects: ObjectRune[];
  forms: FormRune[];
  actions: ActionRune[];
  amplifiers: AmplifierRune[];
  conditions: ConditionRune[];
  targets: TargetRune[];
  reactions: Reaction[];
  backfires: Map<string, Backfire>;
  conflicts: ConflictRule[];
  rules: Rules;
}

export type DiagnosticCode =
  | 'empty'
  | 'unknown_rune'
  | 'bad_order'
  | 'missing_energy'
  | 'missing_action'
  | 'missing_target'
  | 'duplicate_slot'
  | 'too_many_actions'
  | 'too_many_amplifiers';

export interface Diagnostic {
  code: DiagnosticCode;
  message: string;
  /** Позиция токена в цепочке, если ошибка относится к конкретной руне. */
  index?: number;
}

export interface ParsedChain {
  text: string;
  runes: Rune[];
  codes: number[];
  diagnostics: Diagnostic[];
  ok: boolean;
}

export interface Visual {
  color: string;
  particles: string;
  geometry: string;
  motion: string[];
  scale: number;
  reactionFx: string[];
  /** Id усилителей — для дополнительных колец в анимации каста. */
  amplifiers: string[];
}

/** Состояние цели в мире, нужное для проверки условия. */
export interface TargetState {
  tags: Iterable<string>;
  /** Доля здоровья 0..1. */
  hpRatio?: number;
}

export interface ConditionOutcome {
  met: boolean;
  mul: number;
  /** Задержка срабатывания в секундах (для kind = delay). */
  delay: number;
}

export interface CastOptions {
  /** Мастерство по рунам, 0..1. Снижает цену, но не до нуля. */
  mastery?: Record<string, number>;
  /** Запас энергии заклинателя; по умолчанию rules.capacity. */
  capacity?: number;
}

export interface CastResult {
  chain: string;
  /** Заклинание сработало без побочных эффектов. */
  clean: boolean;
  /** Заклинание ничего не делает (пустой результат). */
  empty: boolean;
  cost: number;
  /** Время каста в секундах: сколько длится замах до срабатывания. */
  castTime: number;
  /** Сила на цель без учёта условия (условие проверяется по цели в мире: resolveCondition). */
  powerPerTarget: number;
  targets: number;
  /** Сила по всем целям в лучшем случае (условие выполнено). */
  totalPower: number;
  efficiency: number;
  condition: ConditionRune | null;
  tags: string[];
  reactions: Reaction[];
  backfires: Backfire[];
  visual: Visual | null;
  diagnostics: Diagnostic[];
}
