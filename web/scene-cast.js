// Сыграть заклинание: кого задело, полёт, условие, реакции с целью и местом, урон, состояния.
// Результат каста даёт ядро (src/spell/scene.ts → SceneCast).

import * as THREE from 'three';
import { CAT_COLOR, FX_COLOR } from './scene-look.js';

export function createCast(stage) {
  const {
    player, world, now, floatText, above, particles, heroBlocked, playCasting, playBackfire, playImbue, forwardShot,
    onGround, ally, foes, canHit, bookPos, playForm, chest, castDispel, castRaise, castTimeStop, castSummon, castTeleport,
    effectiveTags, glowMat, temp, wait, setState, tintSurface, lightning, setHp, combat, areaOf, playMotion, state,
  } = stage;

  /**
   * Заклинание ударило в землю или в объект на ней (дерево, заросли, дом): мир меняется по меткам
   * (src/world/effects.ts) — лес загорается, вода замерзает, заросли сгорают. Пятна и искры рисует
   * долина (web/valley-magic.js); здесь — вспышка реакции и подписи.
   */
  function playGround(result, center, report, harm) {
    const dir = center.clone().sub(player.group.position).setY(0);
    const hit = world.castAt(result, harm, center, dir, now());
    if (!hit) return;
    report.ground = { surface: hit.surface, tags: hit.tags, object: hit.object, changes: hit.changes };
    floatText(above(center, 1.8), hit.surface, '#cfd5e2', true);
    for (const r of hit.reactions) {
      report.worldReactions.push(r.id);
      particles(above(center, 0.3), FX_COLOR[r.fx] ?? 0xffffff, { n: 60, speed: 3, up: 2, spread: 2, life: 1.5 });
      floatText(above(center, 2.8), `${r.name}!`, '#f0b85a', true);
    }
    // Новое состояние места: «Горит», «Лёд»… — одной подписью на самое заметное изменение.
    const main = [...hit.changes].sort((a, b) => b.count - a.count)[0];
    if (main) floatText(above(center, 3.6), main.state, '#ffffff', true);
  }

  // ---------- главный вход: сыграть результат каста ----------
  /**
   * @param result CastResult из ядра
   * @param ctx { runes, targetSide, aim, kinds, findReactions, resolveCondition }
   *   aim: auto — по выбранной цели, forward — по линии взгляда, weapon — на клинок (см. TargetAim в ядре)
   * @returns список попаданий с мировыми реакциями и условиями — для журнала метрик
   */
  async function playCast(result, { runes = [], targetSide, aim, kinds, findReactions, resolveCondition }) {
    const report = { hits: [], worldReactions: [], conditions: [], weapon: false };
    if (state.castingNow || state.striking || heroBlocked()) return null;

    // На оружие: каст без цели, энергия уходит в клинок. Само зачарование хранит app (setEnchant).
    // Сейчас заклинаний на оружие нет — зачарование вернётся на этапе О3 (оружие + магия).
    if (aim === 'weapon') {
      await playCasting(result, runes, null);
      if (!result.visual) {
        await playBackfire('rune_scatter');
        return report;
      }
      if (!result.empty) await playImbue(result.visual.color);
      for (const id of result.backfires.map((b) => b.id)) playBackfire(id);
      report.weapon = !result.empty;
      return report;
    }

    // Кого задевает заклинание.
    let primary;
    let center;
    let to;
    let radius = 7.5;
    if (aim === 'forward') {
      // Без наводки: летит по линии взгляда, задевает первый манекен на пути.
      const shot = forwardShot();
      primary = shot.hit;
      to = shot.hit ? null : shot.end;
      center = onGround(shot.hit?.group.position ?? shot.end);
      if (!shot.hit) radius = 2;
    } else if (targetSide === 'self') primary = player;
    else if (targetSide === 'ally') primary = ally;
    else if (targetSide === 'any' && state.point) center = state.point.clone();
    else primary = state.selected;
    center ??= primary.group.position.clone();

    // Автонаводка и точка — маг разворачивается к цели; «Вперёд» — бьёт туда, куда смотрит.
    await playCasting(result, runes, aim === 'forward' ? null : center);
    if (!result.visual) {
      await playBackfire('rune_scatter');
      return report;
    }

    const others = foes
      .filter((d) => d !== primary && canHit(d))
      .map((d) => ({ d, dist: d.group.position.distanceTo(center) }))
      .filter((x) => x.dist < radius)
      .sort((a, b) => a.dist - b.dist)
      .map((x) => x.d);
    const hitList = primary ? [primary] : [];
    for (const d of others) if (hitList.length < result.targets) hitList.push(d);

    const from = bookPos();
    await playForm(result.visual, from, to ?? chest(center));

    for (const id of result.backfires.map((b) => b.id)) playBackfire(id, primary);
    if (result.empty) return report;

    // Особые заклинания: цель не бьют (scene-cast-special.js).
    const place = to ?? center; // куда попало
    if (result.dispel) {
      castDispel(result, primary, hitList, report);
      return report;
    }
    if (result.raise) {
      castRaise(result, primary === player ? player.group.position.clone() : place.clone(), findReactions, report);
      return report;
    }
    if (result.timeStop?.radius > 0 && primary === player) {
      castTimeStop(result, report);
      return report;
    }
    if (result.summon) {
      castSummon(result, primary, place, findReactions, report);
      return report;
    }
    if (result.teleport) castTeleport(result, primary, place);

    const color = new THREE.Color(result.visual.color);

    // Попали в землю (точка или «Вперёд» мимо цели): реакции с поверхностью долины — по тем же меткам.
    if (!primary && world) playGround(result, center, report, kinds.includes('harm'));

    // Условие проверяется до того, как заклинание изменит мир.
    const outcomes = new Map(
      hitList.map((e) => [e, resolveCondition(result.condition, { tags: effectiveTags(e), hpRatio: e.hp / e.maxHp })]),
    );

    // «Отсрочка»: глиф пульсирует на целях, потом срабатывает.
    const delay = Math.max(0, ...[...outcomes.values()].map((o) => o.delay));
    if (delay > 0) {
      await playDelay(hitList, delay, color);
    }

    const support = kinds.length > 0 && kinds.every((k) => k === 'support');
    const harm = kinds.some((k) => k === 'harm' || k === 'control');
    for (const e of hitList) await hitTarget(e, outcomes.get(e), { result, color, support, harm, hitList, findReactions, report });
    return report;
  }

  /** «Отсрочка»: глифы пульсируют на целях delay секунд, потом заклинание срабатывает. */
  async function playDelay(hitList, delay, color) {
    for (const e of hitList) {
      const glyph = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 6), glowMat(color));
      glyph.material.side = THREE.DoubleSide;
      glyph.rotation.x = -Math.PI / 2;
      glyph.position.copy(above(e.group.position, 0.07));
      temp(glyph, delay, (k, m) => {
        m.rotation.z = k * 6;
        m.material.opacity = 0.3 + Math.abs(Math.sin(k * (8 + k * 20))) * 0.7;
      });
      floatText(above(e.group.position, 3.3), `⏳ ${delay} с`, CAT_COLOR.condition, true);
    }
    await wait(delay);
  }

  /**
   * Заклинание попало в сущность e: условие (cond), реакции с её метками, урон или лечение, состояния, движение.
   * hitList — все задетые: разряд перескакивает только на тех, кого заклинание не задело само.
   */
  async function hitTarget(e, cond, { result, color, support, harm, hitList, findReactions, report }) {
    if (result.condition && result.condition.kind !== 'delay') {
      floatText(
        above(e.group.position, 3.6),
        `${cond.met ? '✓' : '✗'} ${result.condition.name} ×${cond.mul}`,
        cond.met ? '#6fe07a' : '#8b93a7',
        true,
      );
      report.conditions.push({ id: result.condition.id, name: result.condition.name, met: cond.met, mul: cond.mul, reason: cond.reason, target: e.name });
    }

    particles(chest(e.group.position), color, { n: 30, speed: 3.5 });
    // Реакции внутри самого заклинания (из ядра) — вспышка на цели и состояние.
    for (const r of result.reactions) {
      particles(chest(e.group.position), FX_COLOR[r.fx] ?? 0xffffff, { n: 25, speed: 2.5, up: 2 });
      r.adds.forEach((tag) => setState(e, tag));
    }
    // Реакции с поверхностью и состояниями мира: те же правила, другие метки.
    const local = findReactions(result.tags, effectiveTags(e));
    let bonus = 0;
    for (const r of local) {
      bonus += r.powerBonus;
      report.worldReactions.push(r.id);
      r.adds.forEach((tag) => setState(e, tag));
      tintSurface(e, FX_COLOR[r.fx] ?? 0xffffff, 2.5);
      particles(above(e.group.position, 0.3), FX_COLOR[r.fx] ?? 0xffffff, { n: 50, speed: 3, up: 2, spread: 1.6, life: 1.4 });
      floatText(above(e.group.position, 3.2), `${r.name}!`, '#f0b85a', true);
      if (r.id === 'chain' || r.id === 'electrified') {
        // Цепь: разряд перескакивает на ближайший проводящий манекен.
        const next = foes
          .filter((d) => d !== e && canHit(d) && !hitList.includes(d) && effectiveTags(d).some((t) => t === 'conductive' || t === 'wet'))
          .sort((a, b) => a.group.position.distanceTo(e.group.position) - b.group.position.distanceTo(e.group.position))[0];
        if (next && next.group.position.distanceTo(e.group.position) < 12) {
          lightning(chest(e.group.position), chest(next.group.position), color);
          const dmg = Math.round(result.powerPerTarget * 0.5);
          floatText(above(next.group.position, 2.4), `−${dmg} ⚡`, '#c9a7ff');
          setState(next, 'stunned', 2);
          setHp(next, next.hp - dmg);
        }
      }
    }

    const amount = Math.round((result.powerPerTarget + bonus) * cond.mul * 10) / 10;
    const healsEnemy = support && (e.kind === 'dummy' || e.kind === 'enemy' || e.kind === 'animal');
    if (support) {
      floatText(above(e.group.position, 2.4), `+${amount}`, healsEnemy ? '#ffd84a' : '#6fe07a');
      setHp(e, e.hp + amount);
    } else if (harm && amount > 0) {
      floatText(above(e.group.position, 2.4), `−${amount}`, '#ff8a5a');
      setHp(e, e.hp - amount);
    }
    // Действия кроме силы: путы и замедление — состояние, толчок — враг правда отлетает (по правилам шага).
    for (const a of result.applies) {
      // Подчинение: сильный (здоровья больше, чем берёт заклинание) сопротивляется — сначала ранить.
      if (result.charm && a.state === result.charm.state) {
        if (e.hp > result.charm.maxHp) {
          floatText(above(e.group.position, 3.4), `сопротивляется (≤ ${result.charm.maxHp} здоровья)`, '#8b93a7', true);
          continue;
        }
        floatText(above(e.group.position, 3.4), 'подчинён!', '#c9a7ff', true);
      }
      // Остановка времени на цель — на столько секунд, сколько дала сила заклинания.
      if (a.state) setState(e, a.state, result.timeStop && a.state === result.timeStop.state ? result.timeStop.seconds : undefined);
      if (a.push && e.core) combat.enemies.push(e.core, ...areaOf(player.group.position), a.push);
    }

    let prev = null;
    for (const m of result.visual.motion) {
      const motion = m === 'repeat' ? prev : m;
      if (motion) await playMotion(motion, e, color);
      prev = motion;
    }
    report.hits.push({ name: e.name, surface: e.surfaceName, amount, world: local.map((r) => r.id), conditionMet: cond.met });
  }

  return { playCast };
}
