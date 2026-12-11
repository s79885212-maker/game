// Сборка бумажного теста новой магии: проверка paper.json и порядок страниц.
// Без Node API — данные приходят готовыми (tools/magic-paper.ts читает их с диска, тесты — тоже).

import { documentHtml } from '../paper/html.ts';
import { parseSpell } from '../../src/spell/index.ts';
import { blockCards } from './cards.ts';
import {
  blankPage,
  calcRulesPage,
  cover,
  examplesPage,
  failuresPage,
  keyPage,
  materialsPage,
  type MagicPaperWorld,
  placeName,
  protocolPage,
  situationPages,
  surveyPage,
} from './sheets.ts';

/** Проблемы paper.json. Пустой список — всё хорошо. */
export function validateMagicPaper(w: MagicPaperWorld): string[] {
  const { p, book, area } = w;
  const problems: string[] = [];
  const { min, max } = book.rules.mana;
  if (!p.manaSteps.length || p.manaSteps.some((m) => !Number.isInteger(m) || m < min || m > max)) problems.push(`manaSteps: целые от ${min} до ${max}`);
  if (!(p.control >= 0 && p.control <= 1)) problems.push('control: от 0 до 1');
  if (!(p.composeMinutes > 0)) problems.push('composeMinutes > 0');
  for (const [k, n] of Object.entries(p.copies)) {
    if (!book.blocks.some((b) => b.stage === k)) problems.push(`copies: нет ступени «${k}»`);
    if (!Number.isInteger(n) || n < 0) problems.push(`copies.${k}: целое ≥ 0`);
  }
  const aspects = (ids: string[], where: string) => ids.forEach((a) => a in book.world.aspects || problems.push(`${where}: нет аспекта «${a}»`));
  for (const e of p.examples) {
    const s = parseSpell(e.chain, book);
    if (s.steps.filter((x) => x.kind === 'energy').length !== 1) problems.push(`examples: «${e.chain}» — на бумаге одна энергия`);
    if (!p.manaSteps.includes(s.mana)) problems.push(`examples: «${e.chain}» — мана ${s.mana} не из manaSteps`);
    if (s.oddities.some((o) => o.code === 'unknown_block')) problems.push(`examples: «${e.chain}» — неизвестный блок`);
    aspects(e.near, `examples «${e.chain}»`);
    aspects(e.absent, `examples «${e.chain}»`);
  }
  for (const s of p.situations) {
    if (!placeName(area, s.point)) problems.push(`situations «${s.title}»: нет точки или зоны «${s.point}» в area.json`);
    aspects(s.near, `situations «${s.title}»`);
    aspects(s.absent, `situations «${s.title}»`);
    for (const m of s.there) if (!book.world.materials.has(m)) problems.push(`situations «${s.title}»: нет вещества «${m}»`);
    if (!s.ideas.length) problems.push(`situations «${s.title}»: нужна хотя бы одна идея для ключа ведущего`);
  }
  return problems;
}

export function buildMagicPaper(w: MagicPaperWorld, date: string): { html: string; pages: number; cards: number } {
  const problems = validateMagicPaper(w);
  if (problems.length) throw new Error(`Ошибки в data/magic/paper.json:\n- ${problems.join('\n- ')}`);
  const cards = blockCards(w.book, w.p);
  const body = [
    calcRulesPage(w),
    materialsPage(w),
    failuresPage(w),
    examplesPage(w),
    blankPage(),
    blankPage(),
    ...situationPages(w),
    keyPage(w),
    protocolPage(w),
    surveyPage(w),
    ...cards.pages,
  ];
  const pages = body.length + 1;
  const html = documentHtml('OPENFW — бумажный тест новой магии', [cover(w, date, pages, cards.count), ...body]);
  return { html, pages, cards: cards.count };
}
