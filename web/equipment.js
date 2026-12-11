// Экипировка мага и позы: меч в правой руке, гримуар в левой.
// Поза собирается каждый кадр из состояния pose: ходьба + каст (гримуар) + удар (меч).
// Анимации только меняют числа в pose — так они не спорят между собой за суставы.

import * as THREE from 'three';
import { makeGrimoire, makeSword } from './models.js';

const lerp = THREE.MathUtils.lerp;
const ease = (k) => 1 - (1 - k) ** 3;
const smooth = (k) => k * k * (3 - 2 * k);

/** Состояние позы. Все значения 0..1, strike = −1 — удара нет; block — насколько поднят блок. */
export function createPose() {
  return { walkPhase: 0, walk: 0, cast: 0, bookOpen: 0, strike: -1, block: 0 };
}

/** Прикрепляет гримуар к левой руке. Меч — через setSword. */
export function equip(rig) {
  const book = makeGrimoire();
  // Книга лежит на ладони страницами вверх, корешок поперёк взгляда.
  book.group.rotation.set(0.2, 0, Math.PI / 2);
  book.group.position.set(0, -0.12, -0.05);
  rig.hands[0].add(book.group);
  return { book, sword: null };
}

/** Меняет меч в правой руке на оружие weapon (строка data/weapons.json). */
export function setSword(rig, gear, weapon) {
  if (gear.sword) {
    rig.hands[1].remove(gear.sword.group);
    gear.sword.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
  gear.sword = makeSword(weapon);
  // Рукоять в кулаке; в стойке клинок смотрит вперёд и вверх под ~35°.
  gear.sword.group.rotation.x = -2.25;
  gear.sword.group.position.set(0, -0.03, 0);
  gear.sword.group.traverse((o) => (o.castShadow = true));
  rig.hands[1].add(gear.sword.group);
  return gear.sword;
}

/** Удар мечом: замах (0–0,35) → рубящий (0,35–0,6) → возврат. Возвращает углы правой руки. */
function strikeArm(k, hold) {
  if (k < 0.35) {
    const e = ease(k / 0.35);
    return { x: lerp(hold.x, 2.7, e), z: lerp(hold.z, 0.65, e), el: lerp(hold.el, 0.55, e), twist: lerp(0, -0.55, e) };
  }
  if (k < 0.6) {
    const e = smooth((k - 0.35) / 0.25);
    return { x: lerp(2.7, 0.15, e), z: lerp(0.65, -0.55, e), el: lerp(0.55, 0.12, e), twist: lerp(-0.55, 0.6, e) };
  }
  const e = smooth((k - 0.6) / 0.4);
  return { x: lerp(0.15, hold.x, e), z: lerp(-0.55, hold.z, e), el: lerp(0.12, hold.el, e), twist: lerp(0.6, 0, e) };
}

/** Применяет позу к суставам гуманоида. */
export function applyPose(rig, gear, pose) {
  const [shL, shR] = rig.arms;
  const [elL, elR] = rig.elbows;
  const sw = Math.sin(pose.walkPhase) * pose.walk;

  // Ноги: шаг и сгиб колена на заносе.
  rig.legs[0].rotation.x = sw * 0.55;
  rig.legs[1].rotation.x = -sw * 0.55;
  rig.knees[0].rotation.x = -Math.max(0, -sw) * 0.9 - 0.05;
  rig.knees[1].rotation.x = -Math.max(0, sw) * 0.9 - 0.05;
  rig.upper.position.y = 0.98 + Math.abs(Math.cos(pose.walkPhase)) * 0.03 * pose.walk;

  // Правая рука держит меч; при ходьбе чуть покачивается. Блок — меч поперёк груди, клинок вверх-влево.
  const b = smooth(pose.block);
  const hold = { x: lerp(0.35 - sw * 0.15, 1.35, b), z: lerp(0.14, -0.75, b), el: lerp(0.95, 1.35, b) };
  const r = pose.strike >= 0 ? strikeArm(pose.strike, hold) : { ...hold, twist: 0 };
  shR.rotation.set(r.x, 0, r.z);
  elR.rotation.x = r.el;
  rig.upper.rotation.y = r.twist;

  // Левая рука: гримуар у бедра → поднят перед собой во время каста.
  const c = ease(pose.cast);
  shL.rotation.set(lerp(0.12 + sw * 0.2, 1.2, c), 0, lerp(-0.1, 0.32, c));
  elL.rotation.x = lerp(0.95, 0.38, c);
  gear.book.setOpen(pose.bookOpen);
}
