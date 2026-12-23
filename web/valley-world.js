// Правила места в долине, без картинки: перевод координат, объекты, магия земли, где можно стоять и во что попал снаряд.
// Отсюда берётся valley — общий объект долины: данные (options) и всё, чем делятся её части. Каждая часть забирает из него
// готовое и отдаёт в него своё (valley.js → createValley); что создаётся позже самой части, она зовёт через valley.имя.
//
// Координаты. В схеме области (x, z) отсчитываются от северо-западного угла. В сцене начало координат — точка area.arena
// (тренировочная площадка), а её высота принята за 0. Поэтому полигон с манекенами стоит на ровной земле, и весь его код
// работает как раньше; маг при этом может уйти в любую точку долины.

import * as THREE from 'three';
import { heightAt, surfaceAt, waterAt } from './world/terrain.js';
import { indexProps, kindHeight, maxSolidRadius, placeProps, solidAt } from './world/props.js';
import { makeWalker } from './world/walk.js';
import { createWorldMagic } from './world/effects.js';

/** options — данные долины из valley-load.js плюс react (реакции меток) и combatSetup (бой: данные, заклинания, защита). */
export function createValleyWorld(options) {
  const { area, t, propsParams, effects, react, params } = options;

  const anchor = area.points.find((p) => p.id === area.arena) ?? area.points.find((p) => p.kind === 'start');
  const [ax, az] = anchor.pos;
  const ay = heightAt(t, ax, az);
  const { res, cell } = t;

  // ---------- перевод координат ----------
  const toArea = (x, z) => [x + ax, z + az];
  const toLocal = ([x, z]) => new THREE.Vector3(x - ax, 0, z - az);
  const groundAt = (x, z) => heightAt(t, x + ax, z + az) - ay;
  const waterLevelAt = (x, z) => {
    const w = waterAt(t, x + ax, z + az);
    return w === null ? null : w - ay;
  };
  /** Верх: вода, если она есть, иначе земля. */
  const topAt = (x, z) => Math.max(groundAt(x, z), waterLevelAt(x, z) ?? -Infinity);
  const surfaceOf = (x, z) => area.surfaces[surfaceAt(t, x + ax, z + az)];

  // ---------- объекты: деревья, камни, дома, объекты на точках (data/props.json) ----------
  const props = placeProps(area, t, propsParams);
  const kindById = new Map(propsParams.kinds.map((k) => [k.id, k]));
  const kindTop = new Map(propsParams.kinds.map((k) => [k.id, kindHeight(k)]));
  const propIndex = indexProps(props);
  const propReach = maxSolidRadius(propsParams);
  /** Магия в мире: состояния земли и объектов (горит, лёд, сгорело), их время и распространение. */
  // climb.tag — магия, дающая эту метку (лоза, груда камней), меняет ходьбу.
  const magic = createWorldMagic(area, t, props, propsParams, effects, react, [params.climb.tag]);
  const kindOf = (p) => magic.kindOf(p);

  /** «Твёрдый» объект (ствол, валун, стена) ближе extra к локальной точке — или null. */
  const solidNear = (x, z, extra) => solidAt(propIndex, kindById, x + ax, z + az, extra, propReach, kindOf);

  /** Снаряд в точке pos упёрся в ствол или стену (ниже верха объекта)? Сгоревшие заросли не держат. */
  function blocksShot(pos) {
    const p = solidNear(pos.x, pos.z, 0.15);
    return !!p && pos.y < p.y - ay + kindTop.get(kindOf(p).id) * p.scale;
  }

  /**
   * Заклинание попало в землю или объект в локальной точке: мир меняется (src/world/effects.ts).
   * dir — откуда летело (от мага к точке): по нему ложится «стена». harm — есть ли среди действий вред.
   * Возвращает отчёт: во что попали, реакции, что изменилось. null — заклинание пустое.
   */
  function castAt(result, harm, pos, dir, now) {
    // Заклинание приносит готовый след (src/spell/scene.ts → impact).
    const impact = result.impact;
    if (!impact) return null;
    return magic.cast(impact, [pos.x + ax, pos.z + az], [dir.x, dir.z], now);
  }

  /** Удар оружием по объектам перед магом (заросли рубятся, пламенный клинок поджигает). */
  function strikeAt(pos, dir, reach, arc, hit, now) {
    return magic.strike([pos.x + ax, pos.z + az], [dir.x, dir.z], reach, arc, hit, now);
  }

  /**
   * Луч (клик мышью) → первая точка на земле или воде, или null. Идём по лучу шагом в клетку сетки
   * и уточняем делением пополам: это сотни чтений карты высот вместо проверки полумиллиона треугольников.
   */
  function rayGround(origin, dir, maxDist) {
    const p = new THREE.Vector3();
    const under = (d) => (p.copy(origin).addScaledVector(dir, d), p.y <= topAt(p.x, p.z));
    let prev = 0;
    for (let d = 0; d <= maxDist; d += cell) {
      if (under(d)) {
        let [lo, hi] = [prev, d];
        for (let k = 0; k < 12; k++) {
          const mid = (lo + hi) / 2;
          if (under(mid)) hi = mid;
          else lo = mid;
        }
        under(hi);
        return p;
      }
      prev = d;
    }
    return null;
  }

  // ---------- проходимость ----------
  /**
   * Можно ли шагнуть из from в to (локальные координаты). Правило одно на песочницу и проверку маршрутов
   * (npm run walk) — src/world/walk.ts: край области, стволы и стены, глубина брода, уклон вверх.
   */
  const walker = makeWalker(area, t, params, props, propsParams, magic);
  // Шагает герой: лазает, а в прыжке (airborne) берёт уступ до jump.height. Враги ходят по walker сами.
  const canStep = (from, to, airborne = false) => walker.canStep(from.x + ax, from.z + az, to.x + ax, to.z + az, true, airborne);

  /** Где стоит тот, кто ходит: земля, а на льду и корнях — гладь воды. */
  const standY = (x, z) => (magic.holdsAt(x + ax, z + az) ? topAt(x, z) : groundAt(x, z));

  /** Ближайшее к точке области [x, z] место, где можно стоять (по спирали до 15 м), — в координатах сцены. */
  function standNear([x, z]) {
    for (let r = 0; r <= 15; r += 0.5) {
      const n = Math.max(1, Math.ceil((2 * Math.PI * r) / 0.5));
      for (let i = 0; i < n; i++) {
        const px = x + Math.cos((i / n) * Math.PI * 2) * r;
        const pz = z + Math.sin((i / n) * Math.PI * 2) * r;
        if (walker.canStand(px, pz)) return toLocal([px, pz]);
      }
    }
    return toLocal([x, z]);
  }

  /**
   * Локальная позиция точки из area.json (на земле или на воде). Если на точке стоит объект —
   * место в паре метров перед ним (по его повороту), чтобы герой не оказался внутри двери или печати.
   */
  function pointPos(id) {
    const p = area.points.find((q) => q.id === id);
    if (!p) return null;
    const pos = toLocal(p.pos);
    const kind = p.model && kindById.get(p.model);
    if (kind) {
      const rot = ((p.rot ?? 0) * Math.PI) / 180;
      const d = kind.radius + 3;
      pos.x += Math.sin(rot) * d;
      pos.z += Math.cos(rot) * d;
    }
    pos.y = topAt(pos.x, pos.z);
    return pos;
  }

  return {
    ...options, res, cell, ax, ay, az, props, kindById, kindTop, magic, toLocal, topAt, toArea, solidNear, kindOf, walker,
    standY, standNear, waterLevelAt, surfaceOf, canStep, castAt, strikeAt, blocksShot, rayGround, pointPos,
  };
}
