// Бой на экране: что показать из событий боя, существ и добычи; здоровье целей; гибель и возрождение мага.
// Правила боя — src/world/combat.ts.

import * as THREE from 'three';

/** Подпись над магом: что сделала защита (src/world/defense.ts → DefenseOutcome). */
const DEFENSE_TEXT = {
  dodged: ['увернулся', '#6fe07a'],
  parried: ['парировал!', '#ffe680'],
  blocked: ['блок', '#9fb8ff'],
  broken: ['защита пробита', '#ff8a5a'],
};

export function createCombatView(stage) {
  const {
    wild, now, animalOf, particles, chest, floatText, above, autoLockOff, player, onCombat, areaOf, combat, tween, ease,
    wait, enemyOf, tint, summonOf, hurtSummon, playForm, onGround, world, handleAllies, allies, knockHero, moveTo,
    updateCamera, state,
  } = stage;

  /** Сколько раз пал каждый враг (номер броска добычи: каждый раз своя). */
  const enemyDeaths = new Map();
  /** Павший роняет добычу по своей таблице (loot.json): враг — по виду, существо — по behavior.loot. */
  function dropLoot(table, key, n, x, z) {
    if (!wild?.loot) return;
    wild.loot.drop(table, key, n, x, z, now());
  }

  /** События существ и добычи (valley.js → wild.drain). */
  function handleWild(events) {
    for (const ev of events) {
      const e = ev.animal ? animalOf.get(ev.animal) : null;
      const at = e?.group.position;
      switch (ev.type) {
        case 'hurt':
          if (e) particles(chest(at), 0xff5a5a, { n: 10, speed: 2.5 });
          break;
        case 'dot':
          if (e) floatText(above(at, 2), `−${ev.amount}`, '#ff8a5a', true);
          break;
        case 'hide':
          if (e) floatText(above(at, 1.8), 'в панцирь', '#8fc98a', true);
          break;
        case 'die':
          if (e) {
            floatText(above(at, 2.2), ev.by === 'predator' ? 'добыча волков' : 'повержен', '#ff6b6b', true);
            if (state.selected === e) autoLockOff();
          }
          dropLoot(ev.loot, ev.animal.id, ev.animal.deaths - 1, ev.animal.x, ev.animal.z);
          break;
        case 'pickup': {
          const name = wild.loot.nameOf(ev.drop.item);
          floatText(above(player.group.position, 2.6), `+${ev.taken} ${name}`, '#ffd84a', true);
          onCombat?.({ type: 'loot', item: ev.drop.item, name, taken: ev.taken, total: wild.loot.bag.get(ev.drop.item) ?? 0 });
          break;
        }
        case 'full':
          onCombat?.({ type: 'lootFull', item: ev.drop.item, name: wild.loot.nameOf(ev.drop.item) });
          break;
      }
    }
  }

  function setHp(e, hp) {
    if (e.animal) {
      // Существо: урон считает ядро (панцирь, щит), лечение — просто здоровье.
      const a = e.animal;
      if (a.mode === 'dead') return;
      if (hp < a.hp) handleWild(wild.fauna.hurt(a, a.hp - hp, ...areaOf(player.group.position), now()));
      else a.hp = Math.min(a.maxHp, hp);
      return;
    }
    if (e.core?.mode === 'dead') return; // повержен — до возрождения лагеря
    const before = e.hp;
    e.hp = Math.max(0, Math.min(e.maxHp, hp));
    e.label.querySelector('.hp > div').style.width = `${(e.hp / e.maxHp) * 100}%`;
    // Ранили врага — он и соседи по лагерю бросаются на мага, даже если не видели его.
    if (e.core && e.hp < before) handleCombat(combat.enemies.provoke(e.core));
    if (e.hp <= 0 && e.kind === 'dummy') {
      floatText(above(e.group.position, 2.6), 'повержен', '#ff6b6b', true);
      tween(0.4, (k) => (e.group.rotation.x = -ease(k) * Math.PI / 2))
        .then(() => wait(1.2))
        .then(() => {
          e.group.rotation.x = 0;
          setHp(e, e.maxHp);
        });
    }
  }

  // ---------- бой: что показать из событий боя ----------
  const heroAlive = () => !combat || combat.hero.alive;
  // defense — выносливость и защита героя (src/world/defense.ts), warrior — data/warrior.json; даёт app.js.
  /** Почему маг сейчас не может колдовать и бить ('' — может). */
  function heroBlocked() {
    if (!combat) return '';
    if (!combat.hero.alive) return 'Маг повержен';
    if (!combat.hero.status.act) return 'Маг оглушён или сбит с ног';
    return '';
  }

  function handleCombat(events) {
    for (const ev of events) {
      const foe = ev.enemy ? enemyOf.get(ev.enemy) : null;
      const at = foe?.group.position;
      switch (ev.type) {
        case 'notice':
          floatText(above(at, 2.6), '!', '#ffd84a');
          break;
        case 'windup':
          // Удар — враг вспыхивает красным на время замаха; каст — цепочку видно над головой (в подписи).
          if (ev.enemy.action?.kind === 'attack') tint(foe, 0xff5040, ev.enemy.type.attack.windup);
          break;
        case 'attack': {
          const victim = ev.decoy ? summonOf.get(ev.decoy) : null;
          const foeHit = ev.victim ? enemyOf.get(ev.victim) : null; // враг ударил врага (подчинение)
          if (!ev.hit) floatText(above(at, 2.4), 'мимо', '#8b93a7', true);
          else if (foeHit) {
            particles(chest(foeHit.group.position), 0xff5a5a, { n: 14, speed: 3 });
            floatText(above(foeHit.group.position, 2.4), `−${ev.damage}`, '#c9a7ff', true);
          } else if (victim) hurtSummon(victim, ev.damage);
          else if (!ev.decoy) particles(chest(player.group.position), 0xff5a5a, { n: 18, speed: 3 });
          break;
        }
        case 'cast': {
          const s = ev.spell;
          if (ev.victim && s.aim !== 'self') {
            const foeHit = enemyOf.get(ev.victim);
            if (foeHit) playForm(s.result.visual, chest(at), ev.hit ? chest(foeHit.group.position) : onGround(world.toLocal([ev.toX, ev.toZ]), 1.2));
            break;
          }
          if (ev.decoy && s.aim !== 'self') {
            // Враг-маг колдует в существо.
            const victim = summonOf.get(ev.decoy);
            if (victim) {
              playForm(s.result.visual, chest(at), ev.hit ? chest(victim.group.position) : onGround(world.toLocal([ev.toX, ev.toZ]), 1.2));
              if (ev.hit && !s.support) hurtSummon(victim, s.power);
            }
            break;
          }
          if (s.aim === 'self') {
            particles(above(at, 0.3), new THREE.Color(s.result.visual.color), { n: 40, speed: 2.5, up: 4, spread: 0.4, life: 1.3 });
            if (s.support) floatText(above(at, 2.4), `+${s.power}`, '#ffd84a');
            break;
          }
          const to = ev.hit ? chest(player.group.position) : onGround(world.toLocal([ev.toX, ev.toZ]), 1.2);
          playForm(s.result.visual, chest(at), to);
          if (!ev.hit) floatText(above(player.group.position, 2.8), 'увернулся', '#6fe07a', true);
          break;
        }
        case 'turned':
          floatText(above(at, 3), ev.on ? 'на вашей стороне' : 'очнулся!', ev.on ? '#c9a7ff' : '#ff6b6b', true);
          tint(foe, ev.on ? 0xc9a7ff : 0xff5040, 0.8);
          break;
        case 'interrupt':
          floatText(above(at, 2.6), 'сбит!', '#6fe07a', true);
          break;
        case 'dot':
          floatText(above(foe ? at : player.group.position, 2.2), `−${ev.amount}`, '#ff8a5a', true);
          break;
        case 'die':
          if (foe) {
            floatText(above(at, 2.6), 'повержен', '#ff6b6b', true);
            if (state.selected === foe) autoLockOff();
            const n = enemyDeaths.get(ev.enemy.id) ?? 0;
            enemyDeaths.set(ev.enemy.id, n + 1);
            dropLoot(ev.enemy.type.id, ev.enemy.id, n, ev.enemy.x, ev.enemy.z);
          } else handleAllies(allies.clear()); // маг погиб — призванные рассеиваются
          break;
        case 'feed':
          if (ev.enemy.mode === 'feed' && foe) floatText(above(at, 2.2), 'ест', '#8b93a7', true);
          break;
        case 'heroHit':
          if (ev.amount > 0) floatText(above(player.group.position, 2.4), `−${Math.round(ev.amount * 10) / 10}`, '#ff5a5a');
          // Что сделала защита (src/world/defense.ts): рывок, парирование, блок, пробитая защита.
          if (ev.defense !== 'hit') floatText(above(player.group.position, 3.4), DEFENSE_TEXT[ev.defense][0], DEFENSE_TEXT[ev.defense][1], true);
          if (ev.defense === 'parried' && foe) particles(chest(at), 0xfff2a8, { n: 30, speed: 4 });
          for (const r of ev.reactions) floatText(above(player.group.position, 3.1), `${r}!`, '#f0b85a', true);
          if (ev.push) knockHero(ev.fromX, ev.fromZ, ev.push);
          break;
      }
      // Остальное (смерть мага, новая точка возрождения, каст врага, кто ранил) показывает app.js.
      onCombat?.(ev);
    }
  }

  /** Возродить мага у последней значимой точки (после экрана смерти). */
  function respawnHero() {
    if (!combat || combat.hero.alive) return null;
    const p = combat.respawn();
    moveTo(world.standNear(p.pos)); // в обзоре камера едет вместе с магом
    if (state.view !== 'overview') updateCamera(1, true);
    return p;
  }

  return { setHp, heroBlocked, heroAlive, handleCombat, handleWild, respawnHero };
}
