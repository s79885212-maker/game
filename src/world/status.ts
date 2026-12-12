// Временные состояния в бою: что значит «опутан», «оглушён», «горит» для того, кто в этом состоянии.
//
// Состояния — те же метки, что добавляют реакции (burning, stuck, stunned…) и действия заклинаний
// (applies.state: rooted, slowed…). Здесь — только правило, как они складываются; смысл и длительность
// каждого — data/combat.json → states. Новое состояние = одна строка в данных.
//
// Состояния хранятся как Map<метка, время окончания> (секунды того же счётчика, что now).

/** Смысл состояния. Чего нет — не меняется. */
export interface StateDef {
  /** Длительность, с. */
  seconds: number;
  /** Множитель скорости (0 — стоит на месте). Несколько — берётся произведение. */
  move?: number;
  /** false — не может атаковать и колдовать. */
  act?: boolean;
  /** Урон в секунду. */
  dps?: number;
  /** Множитель дальности, на которой видит сам (ослеплён). */
  sight?: number;
  /** Множитель дальности, на которой его видят другие (в пару). */
  hidden?: number;
  /** Множитель входящего урона (щит). */
  damage?: number;
  /** Подчинён: дерётся за героя (enemies.ts). */
  turned?: boolean;
  /** Время стоит: другие состояния не идут (enemies.ts продлевает их на время остановки). */
  paused?: boolean;
  /** Множитель урона и состояний от чужих заклинаний (антимагия — 0). */
  spells?: number;
}

export type StateDefs = Record<string, StateDef>;
export type States = Map<string, number>;

/** Что сейчас действует на существо: всё сложено из активных состояний. */
export interface Status {
  move: number;
  act: boolean;
  dps: number;
  sight: number;
  hidden: number;
  damage: number;
  turned: boolean;
  paused: boolean;
  spells: number;
}

/** Состояние с длительностью из данных; повторное — продлевает, но не укорачивает. */
export function addState(states: States, tag: string, now: number, defs: StateDefs, seconds?: number): void {
  const until = now + (seconds ?? defs[tag]?.seconds ?? 0);
  if (until > (states.get(tag) ?? -Infinity)) states.set(tag, until);
}

/** Активные метки (истёкшие не удаляются здесь — это делает prune). */
export function activeTags(states: States, now: number): string[] {
  const out: string[] = [];
  for (const [tag, until] of states) if (until > now) out.push(tag);
  return out;
}

/** Убрать истёкшие состояния. */
export function prune(states: States, now: number): void {
  for (const [tag, until] of states) if (until <= now) states.delete(tag);
}

export function statusOf(states: States, now: number, defs: StateDefs, out?: Status): Status {
  const s = out ?? { move: 1, act: true, dps: 0, sight: 1, hidden: 1, damage: 1, turned: false, paused: false, spells: 1 };
  s.move = 1;
  s.act = true;
  s.dps = 0;
  s.sight = 1;
  s.hidden = 1;
  s.damage = 1;
  s.turned = false;
  s.paused = false;
  s.spells = 1;
  for (const [tag, until] of states) {
    if (until <= now) continue;
    const d = defs[tag];
    if (!d) continue;
    if (d.move !== undefined) s.move *= d.move;
    if (d.act === false) s.act = false;
    if (d.dps) s.dps += d.dps;
    if (d.sight !== undefined) s.sight *= d.sight;
    if (d.hidden !== undefined) s.hidden *= d.hidden;
    if (d.damage !== undefined) s.damage *= d.damage;
    if (d.turned) s.turned = true;
    if (d.paused) s.paused = true;
    if (d.spells !== undefined) s.spells *= d.spells;
  }
  return s;
}
