// Бумажный тест новой магии (этап М4, ворота 17 янв 2027) → docs/paper/magic-paper.html
//   npm run paper
// Правила сборки, лист расчёта, вещества, сбои, примеры, ситуации долины, ключ ведущего, протокол, анкета,
// карточки блоков. Всё — из data/magic/*.json: поменяли блоки или числа — пересоберите и распечатайте заново.
// Старый набор (руны в 7 слотах) — npm run paper:old, живёт до этапа М9.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadBlockBook } from '../src/spell/index.ts';
import { DATA_DIR, loadArea } from '../src/world/load.ts';
import { buildMagicPaper } from './magic-paper/build.ts';
import type { MagicPaperParams } from './magic-paper/calc.ts';

const OUT = join(import.meta.dirname, '..', 'docs', 'paper', 'magic-paper.html');

const p = JSON.parse(readFileSync(join(DATA_DIR, 'magic', 'paper.json'), 'utf8')) as MagicPaperParams;
const date = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const out = buildMagicPaper({ book: loadBlockBook(), area: loadArea(), p }, date);

mkdirSync(join(OUT, '..'), { recursive: true });
writeFileSync(OUT, out.html);
console.log(`Бумажный тест новой магии: страниц A4 — ${out.pages}, карточек блоков — ${out.cards}`);
console.log(`→ ${OUT}`);
console.log('Печать: A4, масштаб 100%, без полей, с фоном. Откройте файл в браузере → Ctrl+P.');
