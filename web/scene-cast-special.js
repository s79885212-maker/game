// Особые заклинания: развеять, воскресить, остановить время, призвать, переместить.
// Они не бьют цель, а меняют мага, время или приводят существо.
// Вызывает их playCast (scene-cast.js).

import * as THREE from 'three';
import { specFromFallen } from './world/allies.js';
import { STATE_NAMES } from './scene-look.js';
import { WORLD_EDGE } from './scene-move.js';

export function createSpecialCasts(stage) {
  const {
    player, setState, particles, chest, floatText, above, combat, now, enemies, world, fallenSummons, summonRules,
    addSummon, glowMat, temp, foes, canHit, tint, landAt, moveTo, updateCamera, state,
  } = stage;

  /**
   * «Развеять» (SceneCast.dispel): на себя — снять с мага чужую магию и поставить антимагию; на цель —
   * снять с неё магические состояния и сорвать заклинание, которое она готовит.
   */
  function castDispel(result, primary, hitList, report) {
    const d = result.dispel;
    if (primary === player) {
      for (const s of d.states) player.states.delete(s);
      setState(player, d.ward, d.wardSeconds);
      particles(chest(player.group.position), 0xffffff, { n: 50, speed: 3 });
      floatText(above(player.group.position, 3), `антимагия · ${d.wardSeconds} с`, '#e7e9ee', true);
      return;
    }
    for (const e of hitList) {
      let removed;
      let interrupted = false;
      if (e.core) ({ removed, interrupted } = combat.enemies.dispel(e.core, d.states, now()));
      else removed = d.states.filter((s) => e.states.delete(s));
      particles(chest(e.group.position), 0xffffff, { n: 40, speed: 3 });
      const what = removed.map((s) => STATE_NAMES[s] ?? s).join(', ');
      floatText(above(e.group.position, 3.2), interrupted ? 'заклинание сорвано!' : removed.length ? `развеяно: ${what}` : 'магии нет', '#e7e9ee', true);
      report.hits.push({ name: e.name, surface: e.surfaceName, amount: 0, world: [], conditionMet: true });
    }
  }

  /**
   * «Воскресить» (SceneCast.raise, высший блок): ближайший павший у точки попадания (на себя — у мага) встаёт
   * духом и дерётся за мага seconds, потом снова падает. Павшие — враги долины и свои существа.
   */
  function castRaise(result, at, findReactions, report) {
    const r = result.raise;
    const t = now();
    let best = null;
    let bd = r.radius;
    for (const f of enemies) {
      const c = f.core;
      if (c.mode !== 'dead' || t - c.deadAt > r.memory) continue;
      const p = world.toLocal([c.x, c.z]);
      const dd = Math.hypot(p.x - at.x, p.z - at.z);
      if (dd < bd) [best, bd] = [{ enemy: c, pos: p }, dd];
    }
    for (const s of fallenSummons) {
      const dd = Math.hypot(s.x - at.x, s.z - at.z);
      if (t - s.at <= r.memory && dd < bd) [best, bd] = [{ summon: s, pos: new THREE.Vector3(s.x, 0, s.z) }, dd];
    }
    if (!best) {
      floatText(above(at, 2.4), `рядом нет павших (${r.radius} м)`, '#8b93a7', true);
      return;
    }
    best.pos.y = world ? world.groundAt(best.pos.x, best.pos.z) : 0;
    state.summonReact = findReactions;
    let e;
    if (best.enemy) {
      const spec = specFromFallen(best.enemy.type, r, summonRules);
      e = addSummon(spec, best.pos, new THREE.Color(result.visual.color), best.enemy.type.parts);
    } else {
      const s = best.summon;
      fallenSummons.splice(fallenSummons.indexOf(s), 1);
      const spec = { ...s.spec, name: `Дух: ${s.spec.name}`, hp: Math.max(1, Math.round(s.spec.hp * r.hpShare)), lasts: r.seconds };
      e = addSummon(spec, best.pos, s.color);
    }
    e.raised = true;
    floatText(above(best.pos, 3.2), `встал на ${r.seconds} с`, '#c9a7ff', true);
    report.summoned = e.name;
  }

  /**
   * «Остановить» на себя (SceneCast.timeStop, radius > 0): волна от мага — все вокруг замирают, сам маг — нет.
   */
  function castTimeStop(result, report) {
    const ts = result.timeStop;
    const wave = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), glowMat(new THREE.Color(result.visual.color), 0.6));
    wave.material.side = THREE.DoubleSide;
    wave.rotation.x = -Math.PI / 2;
    temp(wave, 0.8, (k, m) => {
      m.position.copy(above(player.group.position, 0.15));
      m.scale.setScalar(Math.max(0.01, k * ts.radius));
      m.material.opacity = 0.6 * (1 - k);
    });
    let stopped = 0;
    for (const f of foes) {
      if (!canHit(f) || f.group.position.distanceTo(player.group.position) > ts.radius) continue;
      setState(f, ts.state, ts.seconds);
      tint(f, 0x9aa8ff, 0.8);
      stopped++;
    }
    floatText(above(player.group.position, 3), `время остановлено · ${ts.seconds} с`, '#9aa8ff', true);
    report.stopped = stopped;
  }

  /**
   * «Призвать» (SceneCast.summon): в точке попадания появляется существо и дерётся за мага.
   * На себя — рядом с магом. Цель и место заклинание не трогает: оживлённое — уже не снаряд.
   */
  function castSummon(result, primary, place, findReactions, report) {
    state.summonReact = findReactions;
    let at = place.clone();
    if (primary === player) at = player.group.position.clone().add(new THREE.Vector3(Math.sin(state.yaw) * -1.6 + 1.2, 0, Math.cos(state.yaw) * -1.6));
    else if (primary) at.add(player.group.position.clone().sub(at).setY(0).normalize().multiplyScalar(1.8));
    if (world) at = world.standNear(world.toArea(at.x, at.z));
    at.y = world ? world.groundAt(at.x, at.z) : 0;
    const e = addSummon(result.summon, at, new THREE.Color(result.visual.color));
    report.summoned = e.name;
  }

  /**
   * «Переместить» (SceneCast.teleport): маг переносится в точку попадания, к цели — на шаг перед ней.
   * В долине — на ближайшее место, где можно стоять (правила шага walk.ts).
   */
  function castTeleport(result, primary, place) {
    const dest = place.clone().setY(0);
    if (primary && primary !== player) dest.add(player.group.position.clone().sub(dest).setY(0).normalize().multiplyScalar(1.5));
    particles(above(player.group.position, 1), new THREE.Color(result.visual.color), { n: 40, speed: 3, up: 2 });
    if (world) landAt(world.standNear(world.toArea(dest.x, dest.z)));
    else moveTo(new THREE.Vector3(THREE.MathUtils.clamp(dest.x, -WORLD_EDGE, WORLD_EDGE), 0, THREE.MathUtils.clamp(dest.z, -WORLD_EDGE, WORLD_EDGE)));
    particles(above(player.group.position, 1), new THREE.Color(result.visual.color), { n: 40, speed: 3, up: 2 });
    floatText(above(player.group.position, 2.6), 'перенос', result.visual.color, true);
    if (state.view !== 'overview') updateCamera(1, true);
  }

  return { castDispel, castRaise, castTimeStop, castSummon, castTeleport };
}
