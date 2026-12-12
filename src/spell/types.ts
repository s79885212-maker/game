// Типы новой магии (docs/magic/vision.md). Ядро без движка и без Node API: только данные и функции.
// Заклинание — цепочка блоков; разбор превращает её в шаги-рецепт, которые выполняются по очереди.

/** Ступень, к которой относится блок (vision §2, §7). */
export type Stage = 'energy' | 'object' | 'phenomenon' | 'direction' | 'amplifier' | 'modifier' | 'condition';

interface BlockBase {
  id: string;
  name: string;
  stage: Stage;
  /** Цена блока в мане (черновая; полный расчёт цены — этап М3). */
  cost: number;
  /** Что делает блок — для карточек и подсказок. */
  text: string;
  /** Порядковый номер в blocks.json: новые блоки — только в конец, номера старых не сдвигаются. */
  code: number;
  /** Высший блок (Остановить, Воскресить): маг ниже stability.json → penalties.high.minLevel держит его хуже. */
  high?: boolean;
}

/** Энергия: чистая создаётся из ничего, природная берётся из мира (vision §3). */
export interface EnergyBlock extends BlockBase {
  stage: 'energy';
  source: 'pure' | 'natural';
  /**
   * Аспект: что это за энергия (жар, вода, молния, пространство…; none — без типа). Чистая — любой аспект,
   * природная — только встречающийся в природе (materials.json → aspects → natural).
   */
  aspect: string;
}

/** Объект: материал, форма, состояние или то, что уже есть в мире (vision §4). */
export interface ObjectBlock extends BlockBase {
  stage: 'object';
  kind: 'material' | 'shape' | 'state' | 'world';
  /** У материала — вещество из materials.json. */
  material?: string;
  /** У формы — какая форма (orb, wall…). */
  shape?: string;
}

export type Motion = 'thrown' | 'pulled' | 'held';

/** Что делает явление: сдвигает свойства на ступени, задаёт движение или добавляет состояние. */
export interface PhenomenonEffect {
  props?: Record<string, number>;
  motion?: Motion;
  adds?: string;
}

/** Явление — что делает магия (vision §5). Действует на то, что стоит перед ним. */
export interface PhenomenonBlock extends BlockBase {
  stage: 'phenomenon';
  group: 'motion' | 'property' | 'existence' | 'life';
  effect: PhenomenonEffect;
}

/** Направление — куда или на кого (vision §6). */
export interface DirectionBlock extends BlockBase {
  stage: 'direction';
  aim: 'self' | 'forward' | 'chosen' | 'weapon';
}

/** Усилитель прикрепляется к явлению; уровень от −3 до +3 без нуля (vision §7). */
export interface AmplifierBlock extends BlockBase {
  stage: 'amplifier';
  /** Что меняет: сила, размер, время… */
  affects: string;
  /** Имя с минусом: «Слабость» вместо «Сила». */
  weakName: string;
}

/** Модификатор прикрепляется к объекту и меняет его (vision §7). */
export interface ModifierBlock extends BlockBase {
  stage: 'modifier';
  /** Состояние, которое модификатор добавляет объекту (sharp — колет). */
  adds: string;
}

/** Условие — к заклинанию целиком: таймер, событие, состояние (vision §7). */
export interface ConditionBlock extends BlockBase {
  stage: 'condition';
  kind: string;
  /** Ставка: множитель силы, если сработало и если нет (больше 0 — vision §7). */
  metMul: number;
  missMul: number;
  /** Каким должно быть свойство цели (kind state). */
  requires?: Record<string, { min?: number; max?: number }>;
  /** Через сколько секунд (kind timer). */
  delay?: number;
}

export type Block =
  | EnergyBlock
  | ObjectBlock
  | PhenomenonBlock
  | DirectionBlock
  | AmplifierBlock
  | ModifierBlock
  | ConditionBlock;

export interface MagicRules {
  mana: { default: number; min: number; max: number };
  levels: { min: number; max: number };
  environment: { pureBasePowerMul: number; pureNearPowerMul: number; naturalNearCostMul: number; naturalAbsentCostMul: number };
  power: { base: number; manaExp: number; perLevel: number; weakFloor: number; affinityMul: number };
  scale: { perLevel: number; floor: number };
  cost: { pureCreateMul: number; weakenDiscountPerLevel: number; maxDiscount: number };
  mastery: { powerBonus: number; costDiscount: number; speedBonus: number };
  castTime: { base: number; perBlock: number };
}

/** Штрафы стабильности (data/magic/stability.json, vision §9). */
export interface StabilityRules {
  freeBlocks: number;
  perBlock: number;
  perPositiveLevel: number;
  perNegativeLevel: number;
  unmastered: number;
  weakMage: number;
  pureAbsent: number;
  perExtraManaStep: number;
  perWorldPhenomenon: number;
  /** Высшие блоки: штраф за каждый уровень мага ниже minLevel. */
  high: { minLevel: number; perLevelBelow: number };
  /** Руки (этап О3): обе заняты оружием и в руке нет предмета мага — штраф busy. */
  hands: { busy: number };
  oddities: Record<string, number>;
}

/** Вид сбоя нестабильного заклинания: собирается из того, что в заклинании есть. */
export interface FailureKind {
  id: string;
  name: string;
  weight: number;
  /** Что должно быть в заклинании: thing, direction, created. */
  needs: string[];
  powerMul: number;
  costMul?: number;
  text: string;
}

// --- Мир: свойства и вещества (vision §10, data/magic/materials.json) ---

/** Свойства вещества: ступени от −2 до +2; нет ключа — 0 («обычное»). */
export type Props = Record<string, number>;

export interface PropInfo {
  name: string;
  /** Слова для −2 и −1. */
  low: [string, string];
  /** Слова для +1 и +2. */
  high: [string, string];
}

/** Ответ вещества: когда свойство дошло до порога — превратиться, получить или потерять состояние. */
export interface MaterialResponse {
  when: Record<string, { min?: number; max?: number }>;
  becomes?: string;
  adds?: string;
  removes?: string;
  text: string;
}

export interface Material {
  id: string;
  name: string;
  props: Props;
  responses: MaterialResponse[];
}

export interface Aspect {
  name: string;
  /** Встречается в природе: природная энергия бывает только таких аспектов; чистая — любого (и none — без типа). */
  natural: boolean;
  /** Явления, которые с этим аспектом сильнее (rules.json → power.affinityMul). */
  affinity?: string[];
  /** Чем становится сама энергия, если перед явлением нет объекта. */
  material: string;
  /** Какие свойства энергия добавляет созданному веществу. */
  adds: Props;
}

export interface Mix {
  of: [string, string];
  makes: string;
  adds?: Props;
}

export interface MagicWorld {
  props: Record<string, PropInfo>;
  materials: Map<string, Material>;
  aspects: Record<string, Aspect>;
  mixes: Mix[];
  /** Состояния словами: burning → «горит». */
  states: Record<string, string>;
  /** Свойства, которые сохраняются при превращении. */
  carry: string[];
}

/** Все блоки, правила и мир — то, что ядро читает из data/magic/. */
export interface BlockBook {
  blocks: Block[];
  byId: Map<string, Block>;
  rules: MagicRules;
  world: MagicWorld;
  stability: { penalties: StabilityRules; failures: FailureKind[] };
}

/** Блок в цепочке: какой и с каким числом (мана у энергии, уровень у усилителя). */
export interface Placed {
  block: Block;
  /** Место в цепочке, с 0 — чтобы интерфейс подсветил нужную руну. */
  index: number;
  /** Мана у энергии, уровень у усилителя; у остальных не бывает. */
  amount?: number;
}

/** Явление с прикреплёнными к нему усилителями. */
export interface PhenomenonStep {
  kind: 'phenomenon';
  phenomenon: Placed;
  amplifiers: Placed[];
}

/**
 * Шаг рецепта. Шаги выполняются по очереди над «рабочим набором» (vision §2.4–2.5):
 * energy — откуда сила; object — создать/взять (несколько блоков подряд — один шаг: вода + шар);
 * phenomenon — что сделать с тем, что перед ним; direction — куда отправить.
 */
export type Step =
  | { kind: 'energy'; energy: Placed }
  | { kind: 'object'; objects: Placed[]; modifiers: Placed[] }
  | PhenomenonStep
  | { kind: 'direction'; direction: Placed };

/**
 * Странности сборки. Это не ошибки: заклинание всё равно собирается, но такие места
 * делают его нестабильным (vision §2.6, §9) или ничего не делают. Насколько нестабильным — этап М3.
 */
export type OddityCode =
  | 'unknown_block'
  | 'no_energy'
  | 'energy_not_first'
  | 'amount_not_allowed'
  | 'bad_amount'
  | 'amplifier_without_phenomenon'
  | 'modifier_without_object'
  | 'nothing_to_act_on'
  | 'no_direction'
  | 'empty'
  | 'unmixable'
  | 'no_effect';

export interface Oddity {
  code: OddityCode;
  /** Места виноватых блоков в цепочке. */
  at: number[];
  /** Что не так, простыми словами. */
  text: string;
  /** Как исправить. */
  fix?: string;
}

export interface ParsedSpell {
  /** Цепочка как написал игрок. */
  text: string;
  /** Цепочка в одном виде (FLAME:10-ORB-THROW-FORWARD): ключ мастерства — та же раскладка, тот же прогресс. */
  canonical: string;
  /** Узнанные блоки по порядку. */
  placed: Placed[];
  steps: Step[];
  conditions: Placed[];
  /** Сколько маны вложено: сумма по энергиям. */
  mana: number;
  oddities: Oddity[];
}

// --- Выполнение рецепта (этап М2, src/spell/run.ts) ---

/** Окружение мага в момент каста: какие аспекты рядом (у воды, у огня) и каких нет совсем. */
export interface CastEnv {
  near?: string[];
  absent?: string[];
}

/** Как окружение изменило энергию (vision §3). */
export interface EnergyUse {
  block: EnergyBlock;
  mana: number;
  /** Множитель цены: природная рядом с аспектом дешевле, без него — дороже. */
  costMul: number;
  /** Множитель силы: чистая рядом с аспектом сильнее. */
  powerMul: number;
}

/** То, что заклинание создало, взяло из мира или сделало из самой энергии. */
export interface Thing {
  /** t1, t2… в порядке появления. */
  id: string;
  /** Откуда: сама энергия, создано магией, уже было в мире. */
  origin: 'energy' | 'created' | 'world';
  /** Вещество из materials.json; у взятого из мира — null: каким оно будет, решит мир при касте (М6). */
  material: string | null;
  shape: string | null;
  props: Props;
  states: string[];
  motion: Motion | null;
  /** Куда отправлено: на себя, вперёд, на выбранное; null — туда, куда смотрит маг. */
  aim: 'self' | 'forward' | 'chosen' | 'weapon' | null;
  /** Сдвиги свойств, которые надо применить к предмету мира, когда он станет известен (origin world). */
  pending: Props;
}

/** Что произошло на шаге — по этому видно, что порядок шагов меняет результат. */
export interface SpellEvent {
  /** Номер шага в ParsedSpell.steps. */
  step: number;
  /** Блок, который это сделал (место в цепочке). */
  at: number;
  /** Каких вещей касается. */
  things: string[];
  /** Летело ли это в момент события («в полёте»). */
  inFlight: boolean;
  text: string;
}

export interface SpellRun {
  spell: ParsedSpell;
  energy: EnergyUse[];
  things: Thing[];
  events: SpellEvent[];
  /** Странности разбора + выполнения (несмешиваемое, явление без эффекта). */
  oddities: Oddity[];
}
