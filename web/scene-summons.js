// Призванные существа в сцене: фигура, подпись, удары и гибель. Ходит и выбирает цель ядро — src/world/allies.ts.

import * as THREE from 'three';
import { makeHumanoid, partsGeometry, UNIT_GEOMETRY } from './models.js';
import { createAllies } from './world/allies.js';

export function createSummons(stage) {
  const {
    world, summonRules, now, scene, tagLabel, makeLabel, entities, particles, above, floatText, tint, canHit,
    effectiveTags, setState, chest, foes, player, state,
  } = stage;

  // Существо — фигура цвета вещества: тяжёлое и твёрдое — глыба-голем на земле, лёгкое — парящий дух.
  // Ходит и выбирает цель ИИ союзника (в координатах сцены), урон и реакции — здесь, как у меча.
  // Враги долины видят существ как приманку: позиции уходят в бой в координатах области (decoys).
  const [offX, offZ] = world ? world.toArea(0, 0) : [0, 0];
  const allies = createAllies(summonRules.limit, world ? (ax, az, bx, bz) => world.canStep({ x: ax, z: az }, { x: bx, z: bz }) : null);
  const summonOf = new Map(); // id существа → сущность сцены
  const allyTargets = []; // цели для ИИ — переиспользуется каждый кадр
  const decoys = []; // приманки для врагов — переиспользуется каждый кадр
  /** Павшие существа (для воскрешения): спека, где и когда пали. Враги — в бою (core.deadAt). */
  const fallenSummons = [];

  function makeSummonModel(s, color, parts = null) {
    // Двойник — полупрозрачная копия мага.
    if (s.illusion) {
      const h = makeHumanoid(0x4d7cff);
      h.group.traverse((o) => {
        if (!o.material) return;
        o.material.transparent = true;
        o.material.opacity = 0.55;
      });
      return { group: h.group, mat: h.mat, golem: true };
    }
    // Дух павшего — его же фигура, призрачная.
    if (parts) {
      const group = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, transparent: true, opacity: 0.6, roughness: 0.6 });
      group.add(new THREE.Mesh(partsGeometry(parts, (shape) => UNIT_GEOMETRY[shape]()), mat));
      return { group, mat, golem: true };
    }
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.6 });
    const add = (geo, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      group.add(m);
      return m;
    };
    const golem = s.tags.includes('heavy') || s.tags.includes('solid');
    if (golem) {
      add(new THREE.BoxGeometry(1.1, 1.2, 0.7), 0, 1.25, 0);
      add(new THREE.BoxGeometry(0.6, 0.5, 0.55), 0, 2.1, 0);
      add(new THREE.BoxGeometry(0.35, 1.1, 0.35), -0.8, 1.1, 0);
      add(new THREE.BoxGeometry(0.35, 1.1, 0.35), 0.8, 1.1, 0);
      add(new THREE.BoxGeometry(0.4, 0.7, 0.4), -0.3, 0.35, 0);
      add(new THREE.BoxGeometry(0.4, 0.7, 0.4), 0.3, 0.35, 0);
    } else {
      add(new THREE.SphereGeometry(0.5, 16, 12), 0, 1.6, 0);
      const tail = add(new THREE.ConeGeometry(0.42, 1.1, 12), 0, 0.85, 0);
      tail.rotation.x = Math.PI;
      mat.transparent = true;
      mat.opacity = 0.85;
    }
    return { group, mat, golem };
  }

  /** Заклинание с «Призвать» попало в точку at — там появляется существо. */
  function addSummon(s, at, color, parts = null) {
    const { ally, events } = allies.summon(s, at.x, at.z, now());
    handleAllies(events);
    const { group, mat, golem } = makeSummonModel(s, color, parts);
    group.position.copy(at);
    scene.add(group);
    const e = {
      kind: 'summon', name: s.name, group, mat, golem, ally,
      states: new Map(), tags: s.tags, lastEmber: 0, baseColor: mat.color.clone(),
      raised: !!parts,
      surfaceName: `призвано · ${Math.round(s.lasts)} с`,
      surfaceTags: `${s.name} · ${s.tags.map(tagLabel).join(', ')} · удар ${s.damage}`,
      decoy: { id: ally.id, x: 0, z: 0 },
    };
    Object.defineProperty(e, 'hp', { get: () => ally.hp, set: (v) => (ally.hp = v) });
    Object.defineProperty(e, 'maxHp', { get: () => ally.maxHp });
    e.label = makeLabel(e);
    e.label.classList.add('summon');
    e.surf = e.label.querySelector('.surf');
    entities.push(e);
    summonOf.set(ally.id, e);
    particles(above(at, 0.4), color, { n: 70, speed: 3, up: 4, spread: 1.2, life: 1.4 });
    floatText(above(at, 2.8), s.name, color, true);
    return e;
  }

  function removeSummon(e) {
    summonOf.delete(e.ally.id);
    entities.splice(entities.indexOf(e), 1);
    e.label.remove();
    scene.remove(e.group);
    e.group.traverse((o) => o.geometry?.dispose());
    e.mat.dispose();
  }

  /** Враг ударил существо (бой → decoy). */
  function hurtSummon(e, amount) {
    const taken = allies.hurt(e.ally.id, amount);
    if (taken > 0) {
      floatText(above(e.group.position, 2.4), `−${Math.round(taken * 10) / 10}`, '#ff8a5a', true);
      tint(e, 0xff5040, 0.2);
    }
  }

  function handleAllies(events) {
    for (const ev of events) {
      const e = summonOf.get(ev.ally.id);
      if (!e) continue;
      if (ev.type === 'windup') tint(e, 0xffffff, ev.ally.spec.windup);
      else if (ev.type === 'strike') {
        const f = ev.target.foe;
        if (!ev.hit || !f || !canHit(f)) continue;
        // Как удар мечом: метки существа реагируют с целью, вещество накладывает свои состояния.
        const found = state.summonReact ? state.summonReact(ev.ally.spec.tags, effectiveTags(f)) : [];
        const amount = Math.round((ev.damage + found.reduce((s, r) => s + r.powerBonus, 0)) * 10) / 10;
        for (const r of found) {
          r.adds.forEach((tag) => setState(f, tag));
          floatText(above(f.group.position, 3.1), `${r.name}!`, '#f0b85a', true);
        }
        for (const st of ev.ally.spec.applies) setState(f, st);
        particles(chest(f.group.position), e.baseColor, { n: 20, speed: 3 });
        floatText(above(f.group.position, 2.4), `−${amount}`, '#ff8a5a');
        stage.setHp(f, f.hp - amount);
      } else if (ev.type === 'gone') {
        particles(above(e.group.position, 0.8), e.baseColor, { n: 50, speed: 2.5, up: 2, spread: 1, life: 1.2 });
        floatText(above(e.group.position, 2.6), ev.why === 'killed' ? (ev.ally.spec.illusion ? 'иллюзия развеяна' : 'повержено') : 'рассеялось', '#8b93a7', true);
        // Павшее существо можно поднять «Воскресить» (иллюзию и уже поднятого — нет).
        if (ev.why === 'killed' && !ev.ally.spec.illusion && !e.raised) {
          fallenSummons.push({ spec: ev.ally.spec, x: e.group.position.x, z: e.group.position.z, at: now(), color: e.baseColor.clone() });
          if (fallenSummons.length > 8) fallenSummons.shift();
        }
        removeSummon(e);
      }
    }
  }

  /** Шаг существ: цели — живые манекены и враги, приманки — врагам долины. Без новых объектов. */
  function updateAllies(t, dt) {
    allyTargets.length = 0;
    for (let i = 0; i < foes.length; i++) {
      const f = foes[i];
      const tg = (f._allyTarget ??= { id: `foe:${i}`, x: 0, z: 0, alive: true, foe: f });
      tg.x = f.group.position.x;
      tg.z = f.group.position.z;
      tg.alive = canHit(f) && f.hp > 0 && !f.core?.status.turned; // подчинённого не трогают
      allyTargets.push(tg);
    }
    const hp = player.group.position;
    allyHero.x = hp.x;
    allyHero.z = hp.z;
    handleAllies(allies.update(t, dt, allyHero, allyTargets));
    decoys.length = 0;
    for (const a of allies.list) {
      const e = summonOf.get(a.id);
      if (!e) continue;
      const y = world ? world.groundAt(a.x, a.z) : 0;
      e.group.position.set(a.x, y + (e.golem ? 0 : 0.4 + Math.sin(t * 3 + a.born) * 0.15), a.z);
      e.group.rotation.y = a.yaw;
      e.decoy.x = a.x + offX;
      e.decoy.z = a.z + offZ;
      decoys.push(e.decoy);
      // Сколько ещё живёт — в подписи, только когда сменилась секунда.
      const sec = Math.max(0, Math.ceil(a.until - t));
      if (e.sec !== sec) e.surf.textContent = `призвано · ${(e.sec = sec)} с`;
    }
  }
  const allyHero = { x: 0, z: 0 };

  return { summonOf, hurtSummon, handleAllies, allies, fallenSummons, addSummon, decoys, updateAllies };
}
