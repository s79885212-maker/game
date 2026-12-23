// Удар оружием: след клинка, стрела, кого задело. Урон и реакции считает ядро (src/spell/weapon.ts → приём use).

import * as THREE from 'three';
import { FX_COLOR } from './scene-look.js';

export function createStrike(stage) {
  const {
    warrior, glowMat, above, player, scene, tween, canHit, foes, heroBlocked, defense, pulseCrosshair, pose, chest,
    effectiveTags, particles, tintSurface, floatText, setState, setHp, combat, areaOf, world, now, state,
  } = stage;

  /** Дуга следа от клинка: тонкое полукольцо по ширине удара, гаснет за долю секунды. */
  function slashTrail(color, reach, arcDeg) {
    const arc = THREE.MathUtils.degToRad(arcDeg);
    const g = new THREE.Group();
    const look = warrior.strikeLook.slash; // числа вида — warrior.json → strikeLook
    const m = new THREE.Mesh(new THREE.RingGeometry(reach * look.from, reach * look.to, look.segments, 1, Math.PI / 2 - arc / 2, arc), glowMat(color, look.opacity));
    m.material.side = THREE.DoubleSide;
    m.rotation.x = -Math.PI / 2;
    g.add(m);
    g.position.copy(above(player.group.position, look.height));
    g.rotation.set(0, state.yaw, look.tilt);
    scene.add(g);
    return tween(look.time, (k) => (m.material.opacity = look.opacity * (1 - k))).then(() => {
      scene.remove(g);
      m.geometry.dispose();
      m.material.dispose();
    });
  }

  /** Стрела: тонкая линия от мага к цели, гаснет за 0,3 с. */
  function arrowTrail(color, from, to) {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const look = warrior.strikeLook.arrow;
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: look.opacity }));
    scene.add(line);
    return tween(look.time, (k) => (line.material.opacity = look.opacity * (1 - k))).then(() => {
      scene.remove(line);
      geo.dispose();
      line.material.dispose();
    });
  }

  /** Цель стрелы: выбранная, если она впереди и в пределах reach, иначе ближайшая в конусе arc. */
  function arrowTarget(reach, arcDeg) {
    const facing = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    const ok = (d) => {
      if (!canHit(d)) return false;
      const to = d.group.position.clone().sub(player.group.position).setY(0);
      return to.length() <= reach && facing.angleTo(to) <= Math.max(THREE.MathUtils.degToRad(arcDeg) / 2, 0.8);
    };
    if (state.selected && ok(state.selected)) return state.selected;
    let best = null;
    let bestDist = Infinity;
    for (const d of foes) {
      if (!ok(d)) continue;
      const to = d.group.position.clone().sub(player.group.position).setY(0);
      if (facing.angleTo(to) > THREE.MathUtils.degToRad(arcDeg) / 2) continue;
      if (to.length() < bestDist) {
        bestDist = to.length();
        best = d;
      }
    }
    return best;
  }

  /**
   * Приём оружия. use — приём из ядра (kit.weapon(id).move): time, reach, arc, ranged, push и hit(targetTags) —
   * урон, метки, реакции. Ближний — задевает всех в пределах reach и ширины arc перед магом (360° — вокруг);
   * стрела — одну цель впереди. Возвращает отчёт для журнала и мастерства: кого задели (target, what).
   */
  async function playStrike(use) {
    if (!state.weapon || state.striking || state.castingNow || heroBlocked() || defense?.blocking()) return null;
    const computeStrike = use.hit;
    state.striking = true;
    pulseCrosshair();
    const report = { hits: [] };
    const dur = use.time + 0.3;
    const hitAt = 0.48;
    let done = false;
    const color = new THREE.Color(state.enchant?.color ?? state.weapon.glow ?? warrior.strikeLook.slash.color);
    await tween(dur, (k) => {
      pose.strike = k;
      if (done || k < hitAt) return;
      done = true;
      const facing = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      let targets;
      if (use.ranged) {
        const t = arrowTarget(use.reach, use.arc);
        targets = t ? [t] : [];
        const from = above(player.group.position, warrior.strikeLook.arrow.height);
        arrowTrail(color, from, t ? chest(t.group.position) : from.clone().addScaledVector(facing, use.reach));
      } else {
        slashTrail(color, use.reach, Math.min(use.arc, 359));
        targets = foes.filter((d) => {
          if (!canHit(d)) return false;
          const to = d.group.position.clone().sub(player.group.position).setY(0);
          const dist = to.length();
          if (dist > use.reach + 0.45) return false;
          return dist <= 0.3 || use.arc >= 360 || facing.angleTo(to) <= THREE.MathUtils.degToRad(use.arc) / 2;
        });
      }
      for (const d of targets) {
        const to = d.group.position.clone().sub(player.group.position).setY(0);
        const res = computeStrike(effectiveTags(d));
        const at = chest(d.group.position);
        particles(at, color, { n: 18, speed: 3 });
        for (const r of res.reactions) {
          particles(above(d.group.position, 0.3), FX_COLOR[r.fx] ?? 0xffffff, { n: 30, speed: 2.5, up: 2, spread: 1.4 });
          tintSurface(d, FX_COLOR[r.fx] ?? 0xffffff, 2);
          floatText(above(d.group.position, 3.1), `${r.name}!`, '#f0b85a', true);
        }
        res.adds.forEach((tag) => setState(d, tag));
        floatText(above(d.group.position, 2.4), `−${res.damage}`, state.enchant ? state.enchant.color : '#ffd0a0');
        setHp(d, d.hp - res.damage);
        // Отдача: манекен качается от удара.
        const tilt = to.normalize();
        tween(0.5, (q) => d.group.rotation.set(tilt.z * Math.sin(q * Math.PI) * 0.25 * (1 - q), 0, -tilt.x * Math.sin(q * Math.PI) * 0.25 * (1 - q)));
        // Отбросить (удар щитом, размах): враг — по правилам шага, манекен стоит на месте.
        if (use.push && d.core) combat.enemies.push(d.core, ...areaOf(player.group.position), use.push);
        const target = d.core ? 'enemy' : 'dummy';
        const what = d.core ? d.core.type.id : d.name;
        report.hits.push({ name: d.name, surface: d.surfaceName, damage: res.damage, parts: res.parts, reactions: res.reactions.map((r) => r.id), target, what });
      }
      // Объекты долины перед магом: заросли рубятся (прочность), пламенный клинок поджигает дерево. Стрела — нет.
      if (world && !use.ranged) {
        const hit = world.strikeAt(player.group.position, facing, use.reach, Math.min(use.arc, 359), computeStrike, now());
        if (hit.object) {
          const at = above(player.group.position, 1.2).addScaledVector(facing, state.weapon.reach * 0.7);
          particles(at, color, { n: 18, speed: 3 });
          for (const r of hit.reactions) floatText(above(at, 1.4), `${r.name}!`, '#f0b85a', true);
          for (const c of hit.changes) floatText(above(at, 2), c.state, '#ffffff', true);
          report.hits.push({ name: hit.surface, surface: `объект: ${hit.surface}`, damage: computeStrike(hit.tags).damage, parts: [], reactions: hit.reactions.map((r) => r.id), target: 'object', what: hit.surface });
        }
      }
    });
    pose.strike = -1;
    state.striking = false;
    return report;
  }

  return { playStrike };
}
