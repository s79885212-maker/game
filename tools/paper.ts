// Бумажный тест рунной магии (ворота 1, 17 янв 2027) → docs/paper/paper-test.html
//   npm run paper
// Карточки рун, лист расчёта, таблица реакций, памятка боя, ситуации долины, дуэль, ключ ведущего,
// протокол и анкета. Всё собирается из data/*.json — поменяли руны, пересоберите и распечатайте заново.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadRuneBook } from '../src/magic/index.ts';
import { DATA_DIR, loadArea, loadCombat, loadEffects, loadProps } from '../src/world/load.ts';
import { buildPaper } from './paper/build.ts';
import type { PaperParams } from './paper/cards.ts';

const OUT = join(import.meta.dirname, '..', 'docs', 'paper', 'paper-test.html');

const p = JSON.parse(readFileSync(join(DATA_DIR, 'paper.json'), 'utf8')) as PaperParams;
const world = { book: loadRuneBook(), combat: loadCombat(), area: loadArea(), props: loadProps(), effects: loadEffects(), p };
const date = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const out = buildPaper(world, date);

mkdirSync(join(OUT, '..'), { recursive: true });
writeFileSync(OUT, out.html);
console.log(`Бумажный тест: страниц A4 — ${out.pages}, карточек рун — ${out.runeCards}, карточек врагов — ${out.enemyCards}`);
console.log(`→ ${OUT}`);
console.log('Печать: A4, масштаб 100%, без полей, с фоном. Откройте файл в браузере → Ctrl+P.');
