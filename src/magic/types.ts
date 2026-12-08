// Типы ядра рунной магии. Ядро не зависит от движка: только данные и функции.

export type Category = 'energy' | 'object' | 'form' | 'action' | 'target';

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

export type Rune = EnergyRune | ObjectRune | FormRune | ActionRune | TargetRune;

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
  | 'too_many_actions';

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
  powerPerTarget: number;
  targets: number;
  totalPower: number;
  efficiency: number;
  tags: string[];
  reactions: Reaction[];
  backfires: Backfire[];
  visual: Visual | null;
  diagnostics: Diagnostic[];
}
