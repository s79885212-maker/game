// Сборка бумажного теста целиком: проверка paper.json и порядок страниц.
// Без Node API — данные приходят готовыми (tools/paper.ts читает их с диска, тесты — тоже).

import { parseChain, SLOT_ORDER } from '../../src/magic/index.ts';
import { documentHtml, page } from './html.ts';
import { runeCards } from './cards.ts';
import {
  backfiresPage,
  calcBlankPage,
  calcRulesPage,
  combatPage,
  cover,
  examplesPage,
  duelPage,
  enemyCardsList,
  keyPages,
  type PaperWorld,
  protocolPage,
  reactionsPage,
  rulesPage,
  situationPages,
  situations,
  surveyPage,
} from './sheets.ts';

/** Проблемы paper.json: ссылки на точки, поверхности, руны, оружие. Пустой список — всё хорошо. */
export function validatePaper(w: PaperWorld): string[] {
  const { p, area, book } = w;
  const problems: string[] = [];
  if (!(p.roundSeconds > 0)) problems.push('roundSeconds должен быть > 0');
  if (!(p.composeMinutes > 0)) problems.push('composeMinutes должен быть > 0');
  for (const [c, n] of Object.entries(p.copies)) {
    if (!SLOT_ORDER.includes(c as never)) problems.push(`copies: неизвестный вид руны «${c}»`);
    if (!Number.isInteger(n) || n < 0) problems.push(`copies.${c}: нужно целое ≥ 0`);
  }
  const surface = (id: string, where: string) => {
    if (!area.surfaces.some((s) => s.id === id)) problems.push(`${where}: нет поверхности «${id}» в area.json`);
  };
  for (const s of p.situations) {
    if (!area.points.some((x) => x.id === s.point)) problems.push(`situations: нет точки «${s.point}» в area.json`);
    s.surfaces.forEach((id) => surface(id, `situations.${s.point}`));
  }
  p.duel.surfaces.forEach((id) => surface(id, 'duel'));
  if (!(p.duel.rounds > 0)) problems.push('duel.rounds должен быть > 0');
  for (const c of p.examples) {
    const parsed = parseChain(c, book);
    if (!parsed.ok) problems.push(`examples: «${c}» собран неверно — ${parsed.diagnostics.map((d) => d.message).join('; ')}`);
    if (parsed.levels.some((l) => l !== undefined && Math.abs(l) !== 1)) problems.push(`examples: «${c}» — на бумаге у усилителя только +1 и −1`);
  }
  if (!book.weapons.some((x) => x.id === p.weapon)) problems.push(`weapon: нет оружия «${p.weapon}» в weapons.json`);
  return problems;
}

/** Документ целиком и сколько чего в нём. */
export function buildPaper(w: PaperWorld, date: string): { html: string; runeCards: number; enemyCards: number; pages: number } {
  const problems = validatePaper(w);
  if (problems.length) throw new Error(`data/paper.json:\n- ${problems.join('\n- ')}`);
  const list = situations(w);
  const cards = runeCards(w.book, w.combat, w.p);
  const enemies = enemyCardsList(w, list);
  const cardPages = chunk(cards, 9).map((c) => page('', c.join(''), 'cards'));
  const enemyPages = chunk(enemies, 9).map((c) => page('', c.join(''), 'cards'));
  const sections = [
    cover(w, { runeCards: cards.length, runePages: cardPages.length, enemyCards: enemies.length }, date),
    rulesPage(w),
    calcRulesPage(w),
    examplesPage(w),
    calcBlankPage(w),
    reactionsPage(w),
    backfiresPage(w),
    combatPage(w),
    ...situationPages(w, list),
    duelPage(w),
    ...keyPages(w, list),
    protocolPage(w, list),
    surveyPage(w),
    ...cardPages,
    ...enemyPages,
  ];
  return { html: documentHtml('Бумажный тест рунной магии', sections), runeCards: cards.length, enemyCards: enemies.length, pages: sections.join('').split('<section').length - 1 };
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
