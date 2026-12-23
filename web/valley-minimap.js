// Мини-карта: подложка рисуется один раз, стрелка мага — когда он сдвинулся; клик переносит мага.

import * as THREE from 'three';
import { heightAt, surfaceAt, waterAt } from './world/terrain.js';
import { POI_STYLE } from './valley-points.js';

/** Размер мини-карты в пикселях холста. */
const MINIMAP_PX = 200;

export function createMinimap(valley) {
  const { area, t, props, kindById, toLocal, toArea } = valley;

  /** Подложка: цвет поверхности с тенью рельефа, вода, точки интереса. Рисуется один раз. */
  function drawMinimapBase() {
    const c = document.createElement('canvas');
    c.width = c.height = MINIMAP_PX;
    const g = c.getContext('2d');
    const img = g.createImageData(MINIMAP_PX, MINIMAP_PX);
    const k = area.size / MINIMAP_PX;
    // Цвета three.js в линейном пространстве — переводим обратно в sRGB для холста (один раз на поверхность).
    const srgb = area.surfaces.map((s) => new THREE.Color(s.color).convertLinearToSRGB());
    const waterSrgb = new THREE.Color(area.surfaces.find((s) => s.id === 'water')?.color ?? '#3d7fc0').convertLinearToSRGB();
    for (let py = 0; py < MINIMAP_PX; py++) {
      for (let px = 0; px < MINIMAP_PX; px++) {
        const u = (px + 0.5) * k;
        const v = (py + 0.5) * k;
        // Тень: склоны на северо-запад светлее.
        const shade = 0.75 + (heightAt(t, u - k, v - k) - heightAt(t, u + k, v + k)) * 0.06;
        const col = waterAt(t, u, v) !== null ? waterSrgb : srgb[surfaceAt(t, u, v)];
        const o = (px + py * MINIMAP_PX) * 4;
        const f = Math.max(0.4, Math.min(1.3, shade));
        img.data[o] = Math.min(255, col.r * 255 * f);
        img.data[o + 1] = Math.min(255, col.g * 255 * f);
        img.data[o + 2] = Math.min(255, col.b * 255 * f);
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // Объекты: деревья и камни — тёмные крапинки, дома и объекты на точках — квадратики своего цвета.
    for (const p of props) {
      const kind = kindById.get(p.kind);
      if (p.from === 'scatter') {
        if (kind.radius <= 0) continue;
        g.fillStyle = '#00000038';
        g.fillRect(p.x / k - 0.75, p.z / k - 0.75, 1.5, 1.5);
      } else {
        g.fillStyle = kind.parts[kind.parts.length > 1 ? 1 : 0].color;
        g.fillRect(p.x / k - 1.5, p.z / k - 1.5, 3, 3);
      }
    }
    for (const p of area.points) {
      g.fillStyle = (POI_STYLE[p.kind] ?? POI_STYLE.landmark).color;
      g.strokeStyle = '#000000aa';
      g.beginPath();
      g.arc(p.pos[0] / k, p.pos[1] / k, 3, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    return c;
  }

  /** Подключает мини-карту к холсту. Клик по карте — onPick(локальная точка). */
  function attachMinimap(canvas, onPick) {
    canvas.width = canvas.height = MINIMAP_PX;
    const base = drawMinimapBase();
    const g = canvas.getContext('2d');
    const k = area.size / MINIMAP_PX;
    canvas.addEventListener('click', (ev) => {
      const r = canvas.getBoundingClientRect();
      const u = ((ev.clientX - r.left) / r.width) * area.size;
      const v = ((ev.clientY - r.top) / r.height) * area.size;
      onPick?.(toLocal([u, v]));
    });
    let drawn = '';
    return {
      /** Перерисовка — только если стрелка мага заметно сдвинулась или повернулась. */
      update(playerPos, yaw) {
        const [u, v] = toArea(playerPos.x, playerPos.z);
        const key = `${Math.round(u / k * 2)},${Math.round(v / k * 2)},${Math.round(yaw * 30)}`;
        if (key === drawn) return;
        drawn = key;
        g.drawImage(base, 0, 0);
        g.save();
        g.translate(u / k, v / k);
        g.rotate(-yaw);
        g.fillStyle = '#ffffff';
        g.strokeStyle = '#000000';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(0, -7);
        g.lineTo(5, 5);
        g.lineTo(0, 2);
        g.lineTo(-5, 5);
        g.closePath();
        g.fill();
        g.stroke();
        g.restore();
      },
    };
  }

  return { attachMinimap };
}
