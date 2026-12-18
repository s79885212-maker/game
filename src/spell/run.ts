// Выполнение рецепта по шагам (этап М2, vision §2–§4, §10).
//
// Шаги идут по очереди над «рабочим набором» — тем, что стоит перед явлением:
//   энергия   — откуда сила; окружение делает природную дешевле, чистую сильнее (vision §3);
//   объект    — создать вещество (с добавками аспекта энергии: пламя + вода = горячая вода → пар),
//               смешать (вода + земля = грязь), придать форму, взять то, что в мире;
//   явление   — сдвинуть свойства на ступени, задать движение или добавить состояние;
//               если объекта нет — действует на саму энергию (FLAME-THROW — сгусток огня);
//   направление — куда отправить.
// После каждого сдвига вещество «отвечает» по порогам из materials.json: вода ниже 0 — лёд, дерево от +2 — горит.
// Ответы и смеси — только из данных; в коде нет ни одного вещества.
//
// Силы, цены и стабильности здесь ещё нет — это этап М3. Ядро не бросает исключений на ввод игрока.

import { PROP_MAX, PROP_MIN } from './book.ts';
import { parseSpell } from './parse.ts';
import type {
  BlockBook,
  CastEnv,
  EnergyBlock,
  EnergyUse,
  Oddity,
  ParsedSpell,
  PhenomenonStep,
  Placed,
  Props,
  SpellEvent,
  SpellRun,
  Thing,
} from './types.ts';

const clamp = (v: number) => Math.max(PROP_MIN, Math.min(PROP_MAX, v));
const num = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');

const MOTION_TEXT: Record<string, string> = { thrown: 'летит', pulled: 'притягивается к магу', held: 'удерживается на месте', spun: 'закручивается', blinked: 'переносится' };
const AIM_TEXT: Record<string, string> = { self: 'на себя', forward: 'вперёд, в точку взгляда', chosen: 'на выбранную цель', weapon: 'на оружие' };

/** Свойство словами: «горячее», «очень тяжёлое»; 0 — пусто. */
export function propWord(book: BlockBook, prop: string, value: number): string {
  const info = book.world.props[prop];
  if (!info || value === 0) return '';
  return value < 0 ? info.low[value <= -2 ? 0 : 1] : info.high[value >= 2 ? 1 : 0];
}

/** Вещь словами: «Лёд, шар (холодное, твёрдое)». */
export function describeThing(book: BlockBook, t: Thing): string {
  const shapeName = t.shape ? book.blocks.find((b) => b.stage === 'object' && b.shape === t.shape)?.name.toLowerCase() : null;
  const base = t.material === null ? 'то, что в мире' : (book.world.materials.get(t.material)?.name ?? t.material);
  const words = Object.keys(book.world.props)
    .map((k) => propWord(book, k, t.props[k] ?? 0))
    .filter(Boolean);
  const states = t.states.length ? `; ${t.states.map((s) => book.world.states[s] ?? s).join(', ')}` : '';
  return `${base}${shapeName ? `, ${shapeName}` : ''}${words.length || states ? ` (${words.join(', ')}${states})` : ''}`;
}

export function runSpell(input: string | ParsedSpell, book: BlockBook, env: CastEnv = {}): SpellRun {
  const spell = typeof input === 'string' ? parseSpell(input, book) : input;
  const { world, rules } = book;
  const oddities: Oddity[] = [...spell.oddities];
  const events: SpellEvent[] = [];
  const things: Thing[] = [];
  const energy: EnergyUse[] = [];

  let stepNo = 0;
  const say = (at: number, ts: Thing[], text: string, inFlight = false) =>
    events.push({ step: stepNo, at, things: ts.map((t) => t.id), inFlight, text });

  const make = (origin: Thing['origin'], material: string | null, props: Props = {}): Thing => {
    const t: Thing = { id: `t${things.length + 1}`, origin, material, shape: null, props: {}, states: [], motion: null, aim: null, pending: {} };
    if (material !== null) {
      for (const [k, v] of Object.entries(world.materials.get(material)?.props ?? {})) t.props[k] = v;
      for (const [k, v] of Object.entries(props)) t.props[k] = clamp((t.props[k] ?? 0) + v);
    }
    things.push(t);
    return t;
  };

  const flying = (t: Thing) => t.motion === 'thrown' || t.motion === 'pulled';

  /** Вещество отвечает на свои свойства, пока ответы есть (не больше 5 превращений подряд — защита от петель). */
  const settle = (t: Thing, at: number) => {
    for (let guard = 0; guard < 5 && t.material !== null; guard++) {
      const m = world.materials.get(t.material);
      const r = m?.responses.find((r) => {
        const ok = Object.entries(r.when).every(([k, c]) => {
          const v = t.props[k] ?? 0;
          return (c.min === undefined || v >= c.min) && (c.max === undefined || v <= c.max);
        });
        if (!ok) return false;
        if (r.becomes !== undefined) return true;
        if (r.adds && !t.states.includes(r.adds)) return true;
        if (r.removes && t.states.includes(r.removes)) return true;
        return false;
      });
      if (!r) return;
      if (r.becomes !== undefined) {
        const keep: Props = {};
        for (const k of world.carry) if (t.props[k] !== undefined) keep[k] = t.props[k];
        t.material = r.becomes;
        t.props = { ...(world.materials.get(r.becomes)?.props ?? {}), ...keep };
        if (r.becomes === 'nothing') {
          // Исчезло: ни формы, ни состояний.
          t.shape = null;
          t.states = [];
        }
      }
      if (r.adds && !t.states.includes(r.adds)) t.states.push(r.adds);
      if (r.removes) t.states = t.states.filter((s) => s !== r.removes);
      say(at, [t], `${r.text}${flying(t) ? ' — в полёте' : ''}`, flying(t));
    }
  };

  let aspect: string | null = null;
  let working: Thing[] = [];

  /** Если перед явлением нет объекта — действует сама энергия, ставшая веществом аспекта. */
  const energyThing = (at: number): Thing[] => {
    if (working.length || aspect === null) return working;
    const a = world.aspects[aspect];
    const t = make('energy', a.material);
    say(at, [t], `сама энергия становится веществом: ${describeThing(book, t)}`);
    working = [t];
    return working;
  };

  spell.steps.forEach((step, i) => {
    stepNo = i;
    switch (step.kind) {
      case 'energy': {
        const b = step.energy.block as EnergyBlock;
        const near = env.near?.includes(b.aspect) ?? false;
        const absent = env.absent?.includes(b.aspect) ?? false;
        const use: EnergyUse = { block: b, mana: step.energy.amount ?? rules.mana.default, costMul: 1, powerMul: 1 };
        let note = '';
        // Чистая всегда немного сильнее (vision §3), а рядом со своим аспектом — ещё сильнее.
        if (b.source === 'pure') use.powerMul = rules.environment.pureBasePowerMul;
        if (b.source === 'pure' && near) {
          use.powerMul = rules.environment.pureBasePowerMul * rules.environment.pureNearPowerMul;
          note = ` — рядом ${world.aspects[b.aspect].name}: сильнее ×${num(use.powerMul)}`;
        } else if (b.source === 'pure') {
          note = ` — чистая: сильнее ×${num(use.powerMul)}`;
        } else if (b.source === 'natural' && near) {
          use.costMul = rules.environment.naturalNearCostMul;
          note = ` — рядом ${world.aspects[b.aspect].name}: дешевле ×${num(use.costMul)}`;
        } else if (b.source === 'natural' && absent) {
          use.costMul = rules.environment.naturalAbsentCostMul;
          note = ` — вокруг нет: ${world.aspects[b.aspect].name}: дороже ×${num(use.costMul)}`;
        }
        energy.push(use);
        aspect = b.aspect;
        working = [];
        say(step.energy.index, [], `${b.name}: ${use.mana} маны, ${b.source === 'pure' ? 'создаётся из ничего' : 'берётся из мира'}${note}`);
        break;
      }

      case 'object': {
        const at = step.objects[0].index;
        const adds = aspect ? world.aspects[aspect].adds : {};
        const made: Thing[] = [];
        const materials = step.objects.filter((p) => p.block.stage === 'object' && p.block.kind === 'material');
        const shapes = step.objects.filter((p) => p.block.stage === 'object' && p.block.kind === 'shape');
        const worldOnes = step.objects.filter((p) => p.block.stage === 'object' && p.block.kind === 'world');

        // Смешать вещества по порядку: первое со вторым, результат с третьим…
        let cur: { material: string; extra: Props; from: Placed[] } | null = null;
        const flush = () => {
          if (cur) made.push(make('created', cur.material, sumProps(adds, cur.extra)));
          cur = null;
        };
        for (const p of materials) {
          const mat = (p.block as { material: string }).material;
          if (!cur) {
            cur = { material: mat, extra: {}, from: [p] };
            continue;
          }
          const c: { material: string; extra: Props; from: Placed[] } = cur;
          const mix = world.mixes.find((x) => (x.of[0] === c.material && x.of[1] === mat) || (x.of[1] === c.material && x.of[0] === mat));
          if (mix) {
            say(p.index, [], `${matName(book, c.material)} + ${matName(book, mat)} = ${matName(book, mix.makes)}`);
            cur = { material: mix.makes, extra: sumProps(c.extra, mix.adds ?? {}), from: [...c.from, p] };
          } else {
            oddities.push({
              code: 'unmixable',
              at: [...c.from.map((q) => q.index), p.index],
              text: `${matName(book, c.material)} и ${matName(book, mat)} не смешиваются — получатся рядом, по отдельности`,
              fix: 'Разнесите их по разным объектам: вещество → явление → вещество',
            });
            flush();
            cur = { material: mat, extra: {}, from: [p] };
          }
        }
        flush();

        // Только форма — форма из самой энергии (пламя + шар = огненный шар).
        if (!made.length && !worldOnes.length && shapes.length && aspect) made.push(make('energy', world.aspects[aspect].material));
        for (const _ of worldOnes) made.push(make('world', null));

        const shape = shapes.length ? (shapes[shapes.length - 1].block as { shape: string }).shape : null;
        for (const t of made) {
          if (t.origin !== 'world') t.shape = shape;
          for (const m of step.modifiers) {
            const s = (m.block as { adds: string }).adds;
            if (!t.states.includes(s)) t.states.push(s);
          }
        }
        if (shape && made.length && made.every((t) => t.origin === 'world')) {
          oddities.push({
            code: 'no_effect',
            at: shapes.map((p) => p.index),
            text: 'Форму нельзя придать тому, что уже есть в мире',
            fix: 'Уберите форму или создайте вещество',
          });
        }
        for (const t of made) say(at, [t], t.origin === 'world' ? 'берётся то, что в мире: на что смотрит маг' : `создано: ${describeThing(book, t)}`);
        for (const t of made) settle(t, at);
        working = made;
        break;
      }

      case 'phenomenon':
        applyPhenomenon(step, energyThing(step.phenomenon.index));
        break;

      case 'direction': {
        const ts = energyThing(step.direction.index);
        const aim = (step.direction.block as { aim: Thing['aim'] }).aim;
        for (const t of ts) t.aim = aim;
        if (ts.length) say(step.direction.index, ts, `направлено ${AIM_TEXT[aim ?? 'forward']}`);
        break;
      }
    }
  });

  function applyPhenomenon(step: PhenomenonStep, ts: Thing[]) {
    const p = step.phenomenon;
    if (p.block.stage !== 'phenomenon' || !ts.length) return;
    const e = p.block.effect;
    const level = step.amplifiers.reduce(
      (s, a) => s + (a.block.stage === 'amplifier' && a.block.affects === 'power' ? (a.amount ?? 1) : 0),
      0,
    );
    const scale = Math.max(0, 1 + rules.power.perLevel * level);

    if (e.props) {
      for (const t of ts) {
        const parts: string[] = [];
        let moved = false;
        for (const [k, base] of Object.entries(e.props)) {
          const d = Math.sign(base) * Math.max(1, Math.round(Math.abs(base) * scale));
          if (t.origin === 'world') {
            t.pending[k] = (t.pending[k] ?? 0) + d;
            moved = true;
            continue;
          }
          const before = t.props[k] ?? 0;
          t.props[k] = clamp(before + d);
          if (t.props[k] !== before) moved = true;
          parts.push(`${book.world.props[k].name.toLowerCase()} ${before > 0 ? '+' : ''}${before} → ${t.props[k] > 0 ? '+' : ''}${t.props[k]}`);
        }
        if (t.origin === 'world') say(p.index, [t], `${p.block.name}: сработает на том, что в мире`);
        else if (moved) say(p.index, [t], `${p.block.name}: ${parts.join(', ')}${flying(t) ? ' — в полёте' : ''}`, flying(t));
        if (!moved) {
          oddities.push({
            code: 'no_effect',
            at: [p.index],
            text: `«${p.block.name}» ничего не меняет: ${describeThing(book, t)} — дальше некуда`,
            fix: 'Уберите блок или поставьте явление, которое меняет другое свойство',
          });
        }
        if (t.origin !== 'world') settle(t, p.index);
      }
    }
    if (e.motion) {
      for (const t of ts) {
        const was = flying(t);
        t.motion = e.motion;
        say(p.index, [t], `${p.block.name}: ${describeThing(book, t)} ${MOTION_TEXT[e.motion]}`, was);
      }
    }
    if (e.adds) {
      for (const t of ts) if (!t.states.includes(e.adds)) t.states.push(e.adds);
      say(p.index, ts, `${p.block.name}: ${book.world.states[e.adds] ?? e.adds}`, ts.some(flying));
    }
  }

  return { spell, energy, things, events, oddities };
}

function sumProps(a: Props, b: Props): Props {
  const out: Props = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + v;
  return out;
}

function matName(book: BlockBook, id: string): string {
  return book.world.materials.get(id)?.name ?? id;
}
