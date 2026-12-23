// Кто есть в сцене: маг, союзник, манекены на поверхностях с метками, враги и мирные существа долины.
// У каждого — подпись, метки и состояния.
// Врагов и существ ведёт ядро (src/world/combat.ts, fauna.ts); здесь они становятся целями, как манекены.

import * as THREE from 'three';
import { makeHumanoid, makeMannequin } from './models.js';
import { createRage } from './rage.js';
import { placeLabel } from './labels.js';
import { addState } from './world/status.js';
import { STATE_NAMES } from './scene-look.js';

// Поверхности под манекенами: те же метки, что у рун. Новая поверхность — одна строка.
const SURFACES = [
  { id: 'grass',   name: 'Трава',     tags: ['flammable', 'organic'],          color: 0x3f7d3a },
  { id: 'puddle',  name: 'Лужа',      tags: ['wet', 'liquid', 'conductive'],   color: 0x2d6aa0 },
  { id: 'metal',   name: 'Железо',    tags: ['conductive', 'heavy'],           color: 0x8a9099 },
  { id: 'sand',    name: 'Песок',     tags: ['granular', 'dry'],               color: 0xc8b27a },
  { id: 'oil',     name: 'Масло',     tags: ['flammable', 'liquid'],           color: 0x3a2f22 },
  { id: 'crystal', name: 'Кристаллы', tags: ['focus', 'brittle'],              color: 0x7fc8dc },
];

const PLAYER_HOME = new THREE.Vector3(0, 0, 7);

const ALLY_HOME = new THREE.Vector3(-2.6, 0, 8);

const STATE_SECONDS = 6;

/** Дальше этого (м) подписи врагов скрыты. */
const ENEMY_LABEL_DISTANCE = 45;

export function createEntities(stage) {
  const { labelsEl, scene, warrior, world, tagLabel, now, particles, above, state } = stage;

  const entities = [];

  function makeLabel(entity) {
    const el = document.createElement('div');
    el.className = 'lbl';
    el.innerHTML = `<div class="name"></div><div class="surf"></div><div class="st"></div><div class="hp"><div></div></div>`;
    el.querySelector('.name').textContent = entity.name;
    el.querySelector('.surf').textContent = entity.surfaceName ?? '';
    el._st = el.querySelector('.st'); // строка состояний обновляется в цикле — не ищем её каждый кадр
    el._stText = '';
    labelsEl.appendChild(el);
    return el;
  }

  function addEntity({ kind, name, pos, color, surface }) {
    // Люди — гуманоиды на шарнирах, противники — тренировочные манекены.
    const model = kind === 'dummy' ? makeMannequin() : makeHumanoid(color);
    const { group, mat } = model;
    group.position.copy(pos);
    scene.add(group);
    let patch = null;
    if (surface) {
      patch = new THREE.Mesh(
        new THREE.CircleGeometry(2.1, 40),
        new THREE.MeshStandardMaterial({ color: surface.color, roughness: surface.id === 'oil' || surface.id === 'puddle' ? 0.2 : 0.9, metalness: surface.id === 'metal' ? 0.6 : 0 }),
      );
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(pos.x, 0.02, pos.z);
      patch.receiveShadow = true;
      scene.add(patch);
      if (surface.id === 'crystal') {
        for (let i = 0; i < 6; i++) {
          const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.35 + Math.random() * 0.3), new THREE.MeshStandardMaterial({ color: 0xa8e6f5, roughness: 0.1, metalness: 0.2 }));
          const a = (i / 6) * Math.PI * 2;
          c.position.set(pos.x + Math.cos(a) * 1.5, 0.35, pos.z + Math.sin(a) * 1.5);
          c.scale.y = 1.8;
          c.castShadow = true;
          scene.add(c);
        }
      }
    }
    const e = {
      kind, name, group, mat, patch,
      rig: kind === 'dummy' ? null : model,
      /** Временные состояния из реакций: метка → время окончания. Участвуют в условиях. */
      states: new Map(),
      lastEmber: 0,
      baseColor: mat.color.clone(),
      surfaceBase: surface ? new THREE.Color(surface.color) : null,
      home: pos.clone(),
      tags: surface ? surface.tags : kind === 'player' || kind === 'ally' ? ['organic', 'living'] : [],
      surfaceName: surface ? surface.name : kind === 'player' ? 'вы' : 'союзник',
      surfaceTags: surface ? `${surface.name} · ${surface.tags.join(', ')}` : null,
      hp: 100,
      maxHp: 100,
    };
    e.label = makeLabel(e);
    group.traverse((o) => (o.userData.entity = e));
    if (patch) patch.userData.entity = e;
    entities.push(e);
    return e;
  }

  const player = addEntity({ kind: 'player', name: 'Маг', pos: PLAYER_HOME, color: 0x4d7cff });
  // Ярость воина (warrior.json → inner.look): видна, пока горит усиление (setRage из app.js).
  const rage = warrior?.inner?.look ? createRage(warrior.inner.look) : null;
  if (rage) player.group.add(rage.group);
  const ally = addEntity({ kind: 'ally', name: 'Союзник', pos: ALLY_HOME, color: 0x3fae6a });
  const dummies = SURFACES.map((s, i) => {
    const x = -12.5 + i * 5;
    const z = -3 - Math.cos(((i - 2.5) / 3) * Math.PI * 0.5) * 2;
    return addEntity({ kind: 'dummy', name: `Манекен ${i + 1}`, pos: new THREE.Vector3(x, 0, z), color: 0x9aa0ab, surface: s });
  });

  // ---------- враги долины (data/combat.json) ----------
  // ИИ, здоровье и состояния — в бою (src/world/combat.ts); сущность врага — та, что рисует
  // valley-enemies.js. Здесь она становится целью, как манекен: в неё целятся, бьют, на ней реакции.
  const combat = world?.combat ?? null;
  const stateDefs = combat?.data.states ?? null;
  const enemyOf = new Map(); // ядро врага → сущность
  /** Точка сцены → координаты области [x, z] (в них считает бой). */
  const areaOf = (p) => world.toArea(p.x, p.z);
  const enemies = world ? world.enemyView.entities.map(addEnemy) : [];
  // ---------- мирные существа долины (src/world/fauna.ts) ----------
  // Росолени и мохоспины — тоже цели: урон считает ядро (fauna.hurt: мохоспин в панцире почти неуязвим),
  // павший роняет добычу (src/world/loot.ts), герой подбирает её, проходя рядом.
  const wild = world?.wild ?? null;
  const animalOf = new Map(); // существо ядра → сущность
  const animals = wild ? wild.animals.map(addAnimal) : [];
  /** Все, по кому бьют заклинания и меч: манекены, враги и мирные. */
  const foes = [...dummies, ...enemies, ...animals];
  /** Можно ли попасть: враг жив и не прячется под водой, существо живо. */
  const canHit = (e) => (e.animal ? e.animal.mode !== 'dead' : !e.core || (e.core.mode !== 'dead' && e.core.surfaced));
  /** Враг или существо долины (у них подписи прячутся вдали). */
  const wildling = (e) => !!(e.core || e.animal);

  function addAnimal({ animal: a, group, name }) {
    const e = {
      kind: 'animal',
      name,
      animal: a,
      group,
      mat: { color: new THREE.Color(1, 1, 1) },
      states: a.states, // общие с ядром: горит — ядро считает урон и бегство
      tags: a.tags,
      lastEmber: 0,
      baseColor: new THREE.Color(1, 1, 1),
      surfaceName: a.tags.map(tagLabel).join(', '),
      surfaceTags: `${name} · ${a.tags.map(tagLabel).join(', ')}`,
    };
    Object.defineProperty(e, 'hp', { get: () => a.hp });
    Object.defineProperty(e, 'maxHp', { get: () => a.maxHp });
    group.traverse((o) => (o.userData.entity = e));
    e.label = makeLabel(e);
    e.label.classList.add('enemy');
    animalOf.set(a, e);
    entities.push(e);
    return e;
  }

  function addEnemy(e) {
    const c = e.core;
    Object.assign(e, {
      kind: 'enemy',
      name: c.type.name,
      states: c.states, // общие с боем: состояние из реакции сразу видит ИИ
      tags: c.tags,
      lastEmber: 0,
      baseColor: new THREE.Color(1, 1, 1),
      surfaceName: c.tags.map(tagLabel).join(', '),
      surfaceTags: `${c.type.name} · ${c.tags.map(tagLabel).join(', ')}`,
    });
    Object.defineProperty(e, 'hp', { get: () => c.hp, set: (v) => (c.hp = v) });
    Object.defineProperty(e, 'maxHp', { get: () => c.maxHp });
    e.label = makeLabel(e);
    e.label.classList.add('enemy');
    enemyOf.set(c, e);
    entities.push(e);
    return e;
  }

  // В долине здоровье и состояния мага — у героя боя: враги ранят его, огонь жжёт, смерть — экран.
  if (combat) {
    const hero = combat.hero;
    player.states = hero.states;
    player.tags = hero.tags;
    Object.defineProperty(player, 'hp', { get: () => hero.hp, set: (v) => (hero.hp = v) });
    Object.defineProperty(player, 'maxHp', { get: () => hero.maxHp });
  }
  const chest = (pos) => pos.clone().add(new THREE.Vector3(0, 1.1, 0));

  // ---------- состояния мира ----------
  /** Временное состояние на сущность. В долине длительность — combat.json → states, на полигоне — STATE_SECONDS. */
  function setState(e, tag, seconds) {
    if (stateDefs) addState(e.states, tag, now(), stateDefs, seconds);
    else e.states.set(tag, now() + (seconds ?? STATE_SECONDS));
  }
  function effectiveTags(e) {
    const t = now();
    return [...e.tags, ...[...e.states].filter(([, until]) => until > t).map(([tag]) => tag)];
  }

  const labelPos = new THREE.Vector3();
  /** Подписи над сущностями: место на экране, здоровье, состояния, угольки у горящих. */
  function updateEntityLabels(t) {
    for (const e of entities) {
      // Подписи врагов — только живых, вынырнувших и недалеко.
      if (wildling(e) && (!canHit(e) || e.group.position.distanceTo(player.group.position) > ENEMY_LABEL_DISTANCE)) {
        if (e.label._shown !== false) placeLabel(e.label, 0, 0, (e.label._shown = false));
        continue;
      }
      e.label._shown = true;
      const [x, y, vis] = stage.project(labelPos.copy(e.group.position).setY(e.group.position.y + 2.5));
      // От 1-го лица своя подпись не нужна — она висела бы над головой камеры.
      placeLabel(e.label, x, y, vis && !(state.view === 'first' && e === player));
      // Здоровье меняет не только setHp: враги бьют мага, огонь жжёт, здоровье возвращается само.
      const hpShare = e.hp / e.maxHp;
      if (e.label._hp !== hpShare) {
        e.label._hp = hpShare;
        e.label._hpBar ??= e.label.querySelector('.hp > div');
        e.label._hpBar.style.width = `${hpShare * 100}%`;
      }
      const isSel = e === state.selected && !state.point;
      if (e.label.classList.contains('selected') !== isSel) {
        e.label.classList.toggle('selected', isSel);
        e.label.querySelector('.surf').textContent = isSel && e.surfaceTags ? e.surfaceTags : e.surfaceName;
      }
      // Временные состояния: подпись и угольки, пока горит. Без состояний — ничего не считаем.
      // Враг-маг во время каста показывает цепочку: её можно подсмотреть и повторить.
      const casting = e.core?.action?.kind === 'spell' ? e.core.action.spell.chain : '';
      if (!e.states.size && !e.label._stText && !casting) continue;
      let stText = casting ? `✦ ${casting}` : '';
      let burning = false;
      for (const [tag, until] of e.states) {
        if (until <= t) continue;
        stText += (stText ? ' · ' : '') + (STATE_NAMES[tag] ?? tag);
        burning ||= tag === 'burning';
      }
      if (e.label._stText !== stText) e.label._st.textContent = e.label._stText = stText;
      if (burning && t - e.lastEmber > 0.3) {
        e.lastEmber = t;
        particles(above(e.group.position, 0.4), 0xff7a2a, { n: 8, speed: 1.5, up: 4, spread: 0.8, life: 0.8, size: 0.14 });
      }
    }
  }

  return {
    wild, animalOf, chest, player, makeLabel, entities, canHit, effectiveTags, setState, foes, ally, dummies, areaOf,
    combat, enemyOf, enemies, rage, updateEntityLabels,
  };
}
