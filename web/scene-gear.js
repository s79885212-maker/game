// Снаряжение и поза мага: гримуар в левой руке, оружие в правой, зачарование и свечение клинка.

import * as THREE from 'three';
import { applyPose, createPose, equip, setSword } from './equipment.js';
import { FX_COLOR } from './scene-look.js';

export function createGear(stage) {
  const { player, ally, now, floatText, above, particles, state } = stage;

  // Снаряжение мага: гримуар в левой руке, меч в правой (setWeapon). Поза — каждый кадр из pose.
  const gear = equip(player.rig);
  const pose = createPose();
  const allyPose = createPose();
  const allyGear = { book: { setOpen() {} } };
  let enchantUntil = 0;
  const resetPose = () => Object.assign(pose, createPose());
  /** Позы рук и ног — каждый кадр. */
  function applyPoses() {
    applyPose(player.rig, gear, pose);
    applyPose(ally.rig, allyGear, allyPose);
  }
  let lastEmit = 0;

  // Заклинания вылетают из раскрытого гримуара.
  const bookPos = () => {
    player.group.updateMatrixWorld(true);
    return gear.book.group.localToWorld(new THREE.Vector3(0, 0, -0.08));
  };
  /** Случайная точка на клинке (для излучения). */
  const bladePoint = () => {
    player.group.updateMatrixWorld(true);
    const a = gear.sword.mid.getWorldPosition(new THREE.Vector3());
    const b = gear.sword.tip.getWorldPosition(new THREE.Vector3());
    return a.lerp(b, Math.random() * 1.6 - 0.4);
  };

  // ---------- оружие: удар и зачарование ----------
  /** Меняет оружие в руке (строка data/weapons.json). Зачарование остаётся на руке мага. */
  function setWeapon(w) {
    state.weapon = w;
    setSword(player.rig, gear, w);
  }

  /** Накладывает зачарование (из ядра: enchantFromCast) или снимает его (null). */
  function setEnchant(e) {
    state.enchant = e;
    enchantUntil = e ? now() + e.duration : 0;
    if (!e) return;
    for (const r of e.reactions) {
      floatText(above(player.group.position, 2.6), `${r.name}!`, '#f0b85a', true);
      for (let i = 0; i < 3; i++) particles(bladePoint(), FX_COLOR[r.fx] ?? 0xffffff, { n: 12, speed: 2, up: 2 });
    }
    if (e.conflict) stage.playBackfire(e.conflict.id);
  }

  /** Сколько секунд ещё держится зачарование. */
  const enchantLeft = () => (state.enchant ? Math.max(0, enchantUntil - now()) : 0);

  /** Свечение и излучение клинка: своё (glow оружия) и от зачарования — ярче и чаще. */
  function updateBlade(t) {
    if (!gear.sword) return;
    if (state.enchant && t > enchantUntil) setEnchant(null);
    const glow = state.enchant?.color ?? state.weapon?.glow;
    const mat = gear.sword.bladeMat;
    if (glow) {
      mat.emissive.set(glow);
      mat.emissiveIntensity = (state.enchant ? 1.1 : 0.55) + Math.sin(t * 6) * 0.2;
    } else mat.emissiveIntensity = 0;
    const every = state.enchant ? 0.07 : 0.22;
    if (glow && t - lastEmit > every) {
      lastEmit = t;
      particles(bladePoint(), glow, { n: state.enchant ? 3 : 2, speed: 0.6, up: 2, spread: 0.4, life: 0.6, size: 0.07 });
    }
  }

  return { bookPos, gear, pose, bladePoint, resetPose, applyPoses, updateBlade, setWeapon, setEnchant, enchantLeft };
}
