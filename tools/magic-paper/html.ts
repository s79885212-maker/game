// Общее для печатных страниц бумажного теста: экранирование, страница A4, стили.
// Размеры — в миллиметрах, чтобы карточки при печати «в масштабе 100%» вышли ровно 63×88 мм.

/** Экранирует текст для HTML. */
export function esc(s: string | number): string {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Число для печати: до сотых, с запятой. */
export function num(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',').replace('-', '−');
}

/** Страница A4. kind: 'page' — обычный текст, 'cards' — сетка карточек 3×3. */
export function page(title: string, body: string, kind: 'page' | 'cards' = 'page'): string {
  const head = title ? `<h1>${esc(title)}</h1>` : '';
  return `<section class="${kind}">${head}${body}</section>`;
}

/** Таблица из строк; первая строка — заголовок. */
export function table(head: string[], rows: string[][], cls = ''): string {
  const th = head.length ? `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>` : '';
  const tr = rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
  return `<table class="${cls}">${th}<tbody>${tr}</tbody></table>`;
}

/** Документ целиком. */
export function documentHtml(title: string, sections: string[]): string {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<p class="screen-only">Печать: A4, книжная, масштаб 100% (не «по размеру страницы»), поля — «нет» или «минимальные»,
фон и цвета — включить. Карточки рун — на плотной бумаге, резать по серым линиям.</p>
${sections.join('\n')}
</body>
</html>
`;
}

const CSS = `
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font: 9.5pt/1.35 "Segoe UI", "PT Sans", Arial, sans-serif; color: #1d1d1f; background: #e8e6e1;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.screen-only { max-width: 210mm; margin: 8mm auto 0; padding: 3mm 5mm; background: #fff8dc; border: 1px solid #e0c870; }
section { width: 210mm; height: 297mm; margin: 8mm auto; background: #fff; overflow: hidden; position: relative;
  page-break-after: always; break-after: page; }
section.page { padding: 12mm 13mm; }
section.cards { padding: 16.5mm 10.5mm; display: grid; grid-template-columns: repeat(3, 63mm);
  grid-auto-rows: 88mm; gap: 0; align-content: start; }
@media print {
  body { background: #fff; }
  .screen-only { display: none; }
  section { margin: 0; box-shadow: none; }
}
h1 { font-size: 17pt; margin: 0 0 3mm; letter-spacing: -0.01em; }
h2 { font-size: 12pt; margin: 4mm 0 1.5mm; }
h3 { font-size: 10.5pt; margin: 3mm 0 1mm; }
p { margin: 0 0 2mm; }
ul, ol { margin: 0 0 2mm; padding-left: 5mm; }
li { margin: 0 0 0.6mm; }
.muted { color: #6b6b70; }
.small { font-size: 8pt; }
.chain { font-family: Consolas, "Courier New", monospace; font-size: 8.6pt; letter-spacing: 0.02em; }
table { border-collapse: collapse; width: 100%; margin: 1mm 0 3mm; font-size: 8.6pt; }
th, td { border: 0.25mm solid #c9c7c2; padding: 0.9mm 1.4mm; text-align: left; vertical-align: top; }
th { background: #f1efea; font-weight: 600; }
td.n, th.n { text-align: right; white-space: nowrap; }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
.box { border: 0.3mm solid #c9c7c2; border-radius: 1.5mm; padding: 2.5mm 3mm; margin: 0 0 3mm; }
.box.key { background: #fbf7ec; }
.write { display: inline-block; min-width: 14mm; border-bottom: 0.25mm solid #888; height: 5mm; }
.track { display: flex; flex-wrap: wrap; gap: 0.6mm; margin: 1mm 0; }
.track i { width: 3.6mm; height: 3.6mm; border: 0.2mm solid #999; font-size: 5pt; font-style: normal; color: #aaa;
  display: flex; align-items: center; justify-content: center; }
.slots { display: flex; gap: 1mm; flex-wrap: wrap; margin: 1mm 0 2mm; }
.slots span { border: 0.3mm solid #888; border-radius: 1mm; padding: 0.6mm 1.6mm; font-size: 8.4pt; }
.slots span.opt { border-style: dashed; color: #555; }
.calc td { height: 7mm; }
.proto td { height: 15mm; }
.calc td.lbl { width: 62mm; font-size: 8pt; color: #444; height: auto; }
.situation { height: 82mm; border: 0.3mm solid #c9c7c2; border-radius: 2mm; padding: 4mm 5mm; margin: 0 0 4mm; overflow: hidden; }
.situation h2 { margin-top: 0; }
.tag { display: inline-block; border: 0.2mm solid #b8b5ae; border-radius: 0.8mm; padding: 0 1mm; margin: 0 0.6mm 0.6mm 0;
  font-size: 7.8pt; background: #f6f4ef; white-space: nowrap; }

/* --- Карточка руны 63×88 мм --- */
.card { width: 63mm; height: 88mm; border: 0.2mm dashed #b5b2ab; padding: 2.2mm; position: relative; overflow: hidden; }
.card .in { height: 100%; border-radius: 2.4mm; border: 0.5mm solid var(--c); display: flex; flex-direction: column; overflow: hidden; }
.card .top { background: var(--c); color: var(--ink, #fff); padding: 1.6mm 2.2mm 1.4mm; position: relative; }
.card .cat { font-size: 6.6pt; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.92; }
.card .name { font-size: 13pt; font-weight: 700; line-height: 1.1; padding-right: 10mm; }
.card .id { font-family: Consolas, "Courier New", monospace; font-size: 7.4pt; opacity: 0.92; }
.card .cost { position: absolute; right: 1.6mm; top: 1.6mm; width: 9.5mm; height: 9.5mm; border-radius: 50%;
  background: #fff; color: #1d1d1f; font-weight: 700; font-size: 11pt; display: flex; align-items: center; justify-content: center;
  border: 0.4mm solid rgba(0,0,0,0.25); }
.card .cost small { font-size: 5pt; display: block; }
.card .body { padding: 1.6mm 2.2mm; font-size: 8.4pt; line-height: 1.3; flex: 1; display: flex; flex-direction: column; gap: 1mm; }
.card .big { font-size: 10.5pt; font-weight: 700; }
.card .row b { font-weight: 600; }
.card .foot { margin-top: auto; font-size: 6.6pt; color: #77757a; }
.card.amp .half { flex: 1; display: flex; flex-direction: column; }
.card.amp .half + .half { transform: rotate(180deg); border-top: 0.3mm dashed var(--c); }
.card.amp .half .top { padding: 1.2mm 2.2mm; }
.card.amp .half .name { font-size: 11pt; }
.card.amp .half .body { padding: 1.2mm 2.2mm; }
.card.enemy .hp { margin-top: auto; }
`;
