// Точки интереса из area.json: маркеры (склеены в один меш на точку) и подписи над ними.

import * as THREE from 'three';
import { makeHumanoid, makeMannequin, mergeColored, meshColor, vertexColorMaterial } from './models.js';
import { placeLabel } from './labels.js';
import { freeze } from './valley-shared.js';

/** Как выглядят точки интереса из area.json (цвет маркера и подпись типа). */
export const POI_STYLE = {
  start: { color: '#2e9e4f', label: 'старт' },
  npc: { color: '#4d7cff', label: 'NPC' },
  enemy: { color: '#c4483f', label: 'враги' },
  puzzle: { color: '#f2b705', label: 'головоломка' },
  landmark: { color: '#e7e9ee', label: 'ориентир' },
};

/** Дальше этого расстояния (м) подписи точек скрываются, чтобы не засорять экран. */
const LABEL_DISTANCE = 90;

export function createPoints(valley) {
  const { area, toLocal, topAt, kindTop } = valley;

  function buildMarker(p) {
    const style = POI_STYLE[p.kind] ?? POI_STYLE.landmark;
    if (p.kind === 'npc') {
      const m = makeHumanoid(new THREE.Color(style.color).getHex());
      return { object: m.group, labelY: 2.6 };
    }
    if (p.kind === 'enemy') {
      const m = makeMannequin();
      m.mat.color.set(style.color);
      return { object: m.group, labelY: 2.5 };
    }
    if (p.kind === 'puzzle') {
      // Рунный камень: место головоломки.
      const stone = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 1.8, 0.35),
        new THREE.MeshLambertMaterial({ color: '#5a5248', emissive: style.color, emissiveIntensity: 0.35 }),
      );
      stone.position.y = 0.9;
      const g = new THREE.Group();
      g.add(stone);
      return { object: g, labelY: 2.4 };
    }
    // Ориентир и старт: шест с флажком.
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2), new THREE.MeshLambertMaterial({ color: '#d8d2c4' }));
    pole.position.y = 1.6;
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.04), new THREE.MeshLambertMaterial({ color: style.color, emissive: style.color, emissiveIntensity: 0.2 }));
    flag.position.set(0.42, 2.9, 0);
    g.add(pole, flag);
    return { object: g, labelY: 3.5 };
  }

  const pois = [];
  const markerMaterial = vertexColorMaterial();
  /**
   * Маркер не двигается, поэтому склеивается в один меш: был бы десяток вызовов отрисовки на NPC
   * (и столько же в тень), стал один. Склеиваем по точке, а не все вместе: маркер вне кадра
   * или вне квадрата теней тогда просто не рисуется.
   */
  function bakeMarker(object) {
    object.updateMatrixWorld(true);
    const items = [];
    object.traverse((o) => {
      if (o.isMesh) items.push({ geometry: o.geometry, matrix: o.matrixWorld, color: meshColor(o) });
    });
    const merged = freeze(new THREE.Mesh(mergeColored(items), markerMaterial));
    merged.castShadow = merged.receiveShadow = true;
    object.traverse((o) => o.isMesh && o.geometry.dispose());
    return merged;
  }

  function buildPois(group, labelsEl) {
    for (const p of area.points) {
      const pos = toLocal(p.pos);
      pos.y = topAt(pos.x, pos.z);
      // Посреди полигона маркер не ставим — только подпись; у точки с model вместо маркера её объект.
      const isArena = p.id === area.arena;
      const marker = isArena
        ? { object: null, labelY: 0.5 }
        : p.model
          ? { object: null, labelY: Math.min(6, kindTop.get(p.model) ?? 2) + 0.8 }
          : buildMarker(p);
      if (marker.object) {
        marker.object.position.copy(pos);
        marker.object.rotation.y = Math.atan2(-pos.x, -pos.z); // лицом к центру области
        group.add(bakeMarker(marker.object));
      }
      const style = POI_STYLE[p.kind] ?? POI_STYLE.landmark;
      const el = document.createElement('div');
      el.className = `poi poi-${p.kind}`;
      el.style.setProperty('--c', style.color);
      el.innerHTML = '<b></b><span></span>';
      el.querySelector('b').textContent = p.name;
      el.querySelector('span').textContent =
        p.kind === 'puzzle' ? `${style.label} · ${p.solutions?.length ?? 0} решения` : style.label;
      el.title = [p.note, ...(p.solutions ?? []).map((s) => `• ${s.text}${s.chain ? ` — ${s.chain}` : ''}`)].filter(Boolean).join('\n');
      labelsEl.appendChild(el);
      pois.push({ point: p, pos, labelY: marker.labelY, el, opacity: -1 });
    }
  }

  // ---------- подписи ----------
  const tmp = new THREE.Vector3();
  function updateLabels(project, playerPos) {
    for (const p of pois) {
      const d = p.pos.distanceTo(playerPos);
      if (d > LABEL_DISTANCE) {
        placeLabel(p.el, 0, 0, false);
        continue;
      }
      const [x, y, vis] = project(tmp.copy(p.pos).setY(p.pos.y + p.labelY));
      placeLabel(p.el, x, y, vis);
      const opacity = Math.round(Math.min(1, 1.6 - d / LABEL_DISTANCE) * 20) / 20;
      if (opacity !== p.opacity) p.el.style.opacity = String((p.opacity = opacity));
    }
  }

  return { updateLabels, buildPois };
}
