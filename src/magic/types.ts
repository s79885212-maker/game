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
  /** Перезарядка формы в бою, с: пока идёт, заклинания этой формы не кастуются (caster.ts). */
  cooldown?: number;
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
  /** Что действие делает с целью кроме силы: состояние (путы, замедление) или толчок. */
  applies?: Applies;
}

/**
 * Действие с целью кроме урона: state — временное состояние (смысл и длительность — в данных боя,
 * data/combat.json → states), push — отбросить на N м от мага (минус — притянуть).
 */
export interface Applies {
  state?: string;
  push?: number;
}

export type TargetSide = 'self' | 'ally' | 'enemy' | 'any';

/**
 * Как заклинание находит цель: auto — автонаводка на выбранного врага (дороже);
 * forward — летит туда, куда смотрит маг; weapon — ложится на оружие и срабатывает при ударах.
 * Без aim — по side (на себя, на союзника, в точку).
 */
export type TargetAim = 'auto' | 'forward' | 'weapon';

export interface TargetRune extends RuneBase {
  category: 'target';
  side: TargetSide;
  costMul: number;
  targetsMul: number;
  aim?: TargetAim;
}

/**
 * Усилитель: меняет параметры всего заклинания. Значения — для уровня +1.
 * Уровень L (шкала из rules): множители возводятся в степень L, прибавки умножаются на L.
 * Отрицательный уровень — ослабление: эффект наоборот, зато энергия всего заклинания дешевле.
 */
export interface AmplifierRune extends RuneBase {
  category: 'amplifier';
  powerMul?: number;
  targetsAdd?: number;
  castTimeMul?: number;
  costMul?: number;
  /** На сколько каждый уровень смягчает штраф силы от побочек (минус — усиливает штраф). */
  guard?: number;
  /** Побочный эффект, который усилитель даёт при усилении (цена за мощь). */
  backfire?: string;
  /** Название при отрицательном уровне («Приглушение» для «Усиления»). */
  weakName?: string;
}

/** Действующие параметры усилителя на конкретном уровне. */
export interface AmplifierEffect {
  id: string;
  /** Название с учётом знака уровня. */
  name: string;
  level: number;
  powerMul: number;
  targetsAdd: number;
  castTimeMul: number;
  costMul: number;
  /** Цена самой руны на этом уровне (ослабление бесплатно). */
  runeCost: number;
  /** Скидка ослабления на всё заклинание (1 — нет скидки). */
  discountMul: number;
  guardDelta: number;
  backfire?: string;
  /**
   * Ослабление, которое у этого заклинания ничего не отнимает («Сужение» на одной цели, «Дестабилизация»
   * без побочек): не действует и скидки не даёт. Почему — в issues.
   */
  idle?: boolean;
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
  minBackfirePowerMul: number;
  amplifierLevelMin: number;
  amplifierLevelMax: number;
  weakenDiscountPerLevel: number;
  masteryMaxDiscount: number;
  repeatCostMul: number;
  affinityMul: number;
  backfirePowerMul: number;
  scatterCostMul: number;
  echoPowerMul: number;
  /** Запас энергии мага в бою (caster.ts). Нет в данных — запас не ограничен. */
  pool?: PoolRules;
}

export interface PoolRules {
  max: number;
  /** Энергии в секунду. */
  regen: number;
  /** Через сколько секунд после каста запас начинает расти. */
  regenDelay: number;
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
  /** Человеческие названия меток (data/tags.json). */
  tagNames: Record<string, string>;
  /** Оружие и правила зачарования (data/weapons.json). */
  weapons: Weapon[];
  enchantRules: EnchantRules;
}

/** Оружие: свой урон, скорость и собственный эффект клинка (метки). */
export interface Weapon {
  id: string;
  name: string;
  damage: number;
  /** Длительность удара, с. */
  swingTime: number;
  /** Дальность удара, м. */
  reach: number;
  /** Ширина удара, градусы. */
  arc: number;
  /** Собственный эффект клинка: метки участвуют в реакциях с целью. */
  tags: string[];
  color: string;
  /** Цвет излучения клинка; null — не светится. */
  glow: string | null;
  /** Длина клинка (для модели), м. */
  length: number;
}

export interface EnchantRules {
  /** Сколько ударов держится зачарование. */
  charges: number;
  /** Сколько секунд держится зачарование. */
  duration: number;
  /** Какая доля силы заклинания добавляется к каждому удару. */
  powerShare: number;
}

/** Заклинание, наложенное на оружие (цель «На оружие»). */
export interface Enchant {
  /** Название заклинания для подписи — его цепочка. */
  chain: string;
  /** Метки заклинания: переходят в каждый удар. */
  tags: string[];
  /** Прибавка к урону каждого удара. */
  powerPerHit: number;
  charges: number;
  duration: number;
  /** Цвет излучения — от энергии заклинания. */
  color: string;
  /** Реакции между клинком и заклинанием при наложении (заряд клинка + жар → расплав). */
  reactions: Reaction[];
  /** Конфликт клинка и заклинания (пламенный клинок + мороз): побочка, сила зачарования ослаблена. */
  conflict: Backfire | null;
}

/** Итог одного удара по цели. */
export interface StrikeResult {
  damage: number;
  /** Все метки удара: клинок + зачарование. */
  tags: string[];
  /** Реакции удара с целью (метки поверхности и состояния). */
  reactions: Reaction[];
  /** Метки-состояния, которые удар оставляет на цели. */
  adds: string[];
  /** Из чего сложился урон — для подсказки игроку. */
  parts: string[];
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
  | 'too_many_amplifiers'
  | 'bad_level';

export interface Diagnostic {
  code: DiagnosticCode;
  message: string;
  /** Позиция токена в цепочке, если ошибка относится к конкретной руне. */
  index?: number;
  /** Id рун, из-за которых ошибка. */
  runes?: string[];
  /** Как исправить. */
  fix?: string;
}

/** Насколько серьёзна проблема: error — заклинание не собирается, backfire — побочка,
 * empty — ничего не делает, weak — работает слабее возможного, tip — подсказка. */
export type IssueLevel = 'error' | 'backfire' | 'empty' | 'weak' | 'tip';

/** Объяснение для игрока: что именно мешает заклинанию и как это исправить. */
export interface Issue {
  level: IssueLevel;
  /** Руны-виновники (id) — их подсвечивает интерфейс. */
  runes: string[];
  /** Что мешает, простыми словами. */
  text: string;
  /** Как исправить. */
  fix?: string;
  /** Id побочного эффекта, если проблема его вызывает. */
  backfire?: string;
}

export interface ParsedChain {
  text: string;
  runes: Rune[];
  /** Уровни рун (только у усилителей; у остальных undefined). Параллельно runes. */
  levels: (number | undefined)[];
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
  /** Усилители с уровнями — для колец круга каста (усиление и ослабление разного цвета). */
  amplifiers: { id: string; level: number }[];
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
  /** Почему условие выполнено или нет — для игрока. */
  reason: string;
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
  /** Форма (id руны) и её перезарядка в бою, с. Без формы — '' и 0. */
  form: string;
  cooldown: number;
  /** Что действия делают с целью кроме силы (путы, замедление, толчок) — по одному на действие. */
  applies: Applies[];
  /** Сила на цель без учёта условия (условие проверяется по цели в мире: resolveCondition). */
  powerPerTarget: number;
  targets: number;
  /** Сила по всем целям в лучшем случае (условие выполнено). */
  totalPower: number;
  efficiency: number;
  condition: ConditionRune | null;
  amplifiers: AmplifierEffect[];
  /** Что мешает заклинанию и как исправить, от самого серьёзного. */
  issues: Issue[];
  tags: string[];
  reactions: Reaction[];
  backfires: Backfire[];
  visual: Visual | null;
  diagnostics: Diagnostic[];
}
