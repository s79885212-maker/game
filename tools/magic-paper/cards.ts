// Карточки блоков новой магии 63×88 мм, по 9 на лист A4. Всё на карточке — из data/magic.

import { esc, num, page } from '../paper/html.ts';
import { propWord } from '../../src/spell/index.ts';
import type { Block, BlockBook, Stage } from '../../src/spell/index.ts';
import type { MagicPaperParams } from './calc.ts';

export const STAGE_NAMES: Record<Stage, string> = {
  energy: 'Энергия',
  object: 'Объект',
  phenomenon: 'Явление',
  direction: 'Направление',
  amplifier: 'Усилитель',
  modifier: 'Модификатор',
  condition: 'Условие',
};

const OBJECT_KIND: Record<string, string> = { material: 'вещество', shape: 'форма', state: 'состояние', world: 'то, что в мире' };

/** Свойства вещества словами: «мокрое, проводит, текучее». */
export function propsWords(book: BlockBook, props: Record<string, number>): string {
  return Object.keys(book.world.props)
    .map((k) => propWord(book, k, props[k] ?? 0))
    .filter(Boolean)
    .join(', ');
}

function rows(book: BlockBook, b: Block): string[] {
  const r = book.rules;
  const pen = book.stability.penalties;
  switch (b.stage) {
    case 'energy': {
      const a = book.world.aspects[b.aspect];
      const near =
        b.source === 'pure'
          ? `рядом ${a.name} → сила ×${num(r.environment.pureNearPowerMul)}`
          : `рядом ${a.name} → цена ×${num(r.environment.naturalNearCostMul)}; нет вокруг → ×${num(r.environment.naturalAbsentCostMul)}`;
      const own = book.world.materials.get(a.material)?.name ?? a.material;
      return [
        `<div class="big">${b.source === 'pure' ? 'Чистая: из ничего' : 'Природная: из мира'}</div>`,
        `<div class="row">${esc(near)}</div>`,
        b.source === 'pure' ? `<div class="row">Вещество после неё — цена ×${num(r.cost.pureCreateMul)}</div>` : '',
        `<div class="row">Без объекта сама становится: <b>${esc(own)}</b></div>`,
        Object.keys(a.adds).length ? `<div class="row">Созданному добавляет: <b>${esc(propsWords(book, a.adds))}</b></div>` : '',
        `<div class="row muted">Всегда первая. FLAME:20 — вложить 20 маны.</div>`,
      ];
    }
    case 'object': {
      if (b.kind === 'material' && b.material) {
        const m = book.world.materials.get(b.material)!;
        return [`<div class="row">${esc(propsWords(book, m.props))}</div>`, `<div class="row muted">Блоки объекта подряд — один объект: вещество + форма, вещество + вещество = смесь.</div>`];
      }
      return [`<div class="row muted">Блоки объекта подряд — один объект.</div>`];
    }
    case 'phenomenon': {
      const e = b.effect;
      const parts: string[] = [];
      if (e.props) {
        for (const [k, v] of Object.entries(e.props)) parts.push(`${book.world.props[k].name}: ${v > 0 ? '+' : ''}${v} ступ.`);
      }
      if (e.motion) parts.push({ thrown: 'летит', pulled: 'притягивается к магу', held: 'держится на месте' }[e.motion]);
      if (e.adds) parts.push(book.world.states[e.adds] ?? e.adds);
      return [`<div class="big">${esc(parts.join('; '))}</div>`, `<div class="row muted">Действует на то, что стоит перед ним. Нет объекта — на саму энергию.</div>`];
    }
    case 'amplifier':
      return [
        `<div class="row">Кладётся к явлению слева. Уровень +1…+3 или −1…−3.</div>`,
        `<div class="row"><b>+L</b>: цена ${b.cost} × L, стабильность −${Math.round(pen.perPositiveLevel * 100)}% за ступень</div>`,
        `<div class="row"><b>−L</b> (${esc(b.weakName)}): бесплатно, заклинание −${Math.round(r.cost.weakenDiscountPerLevel * 100)}% цены и +${Math.round(-pen.perNegativeLevel * 100)}% стабильности за ступень</div>`,
        `<div class="row">×(1 + ${num(b.affects === 'power' ? r.power.perLevel : r.scale.perLevel)} × L) к ${esc({ power: 'силе', size: 'размеру', duration: 'времени' }[b.affects] ?? b.affects)}</div>`,
      ];
    case 'modifier':
      return [`<div class="big">${esc(book.world.states[b.adds] ?? b.adds)}</div>`, `<div class="row muted">Кладётся к объекту.</div>`];
    case 'condition':
      return [`<div class="big">сработало ×${num(b.metMul)} · нет ×${num(b.missMul)}</div>`, `<div class="row muted">Ставка на всё заклинание. Стоит где угодно.</div>`];
    default:
      return [];
  }
}

function card(book: BlockBook, b: Block, color: string): string {
  const sub = b.stage === 'object' ? ` · ${OBJECT_KIND[b.kind] ?? b.kind}` : '';
  const body = [`<div class="row">${esc(b.text)}</div>`, ...rows(book, b)].filter(Boolean).join('');
  return `<div class="card" style="--c:${color}"><div class="in">
<div class="top"><div class="cat">${esc(STAGE_NAMES[b.stage])}${esc(sub)}</div><div class="name">${esc(b.name)}</div><div class="id">${esc(b.id)}</div>
<div class="cost">${num(b.cost)}<small>маны</small></div></div>
<div class="body">${body}<div class="foot">№ ${b.code} · OPENFW · бумажный тест</div></div></div></div>`;
}

/** Страницы карточек: копии по ступеням из paper.json → copies. */
export function blockCards(book: BlockBook, p: MagicPaperParams): { pages: string[]; count: number } {
  const all: string[] = [];
  for (const b of book.blocks) {
    const n = p.copies[b.stage] ?? 1;
    for (let i = 0; i < n; i++) all.push(card(book, b, p.colors[b.stage] ?? '#666'));
  }
  const pages: string[] = [];
  for (let i = 0; i < all.length; i += 9) pages.push(page('', all.slice(i, i + 9).join(''), 'cards'));
  return { pages, count: all.length };
}
