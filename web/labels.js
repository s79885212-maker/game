// Подписи над объектами — HTML поверх холста. Двигаем их через transform и только когда подпись
// сдвинулась хотя бы на пиксель: запись left/top каждый кадр заставляет браузер заново
// раскладывать страницу, а transform двигает уже нарисованный слой.

/**
 * Ставит подпись el в точку (x, y) экрана. anchor — сдвиг по вертикали относительно точки:
 * '-100%' — подпись над точкой, '-50%' — по центру.
 */
export function placeLabel(el, x, y, visible = true, anchor = '-100%') {
  const s = (el._at ??= { x: NaN, y: NaN, visible: null });
  if (visible !== s.visible) {
    el.style.display = visible ? '' : 'none';
    s.visible = visible;
  }
  if (!visible) return;
  x = Math.round(x);
  y = Math.round(y);
  if (x === s.x && y === s.y) return;
  s.x = x;
  s.y = y;
  el.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${anchor})`;
}
