// Как заклинание летит (playForm — фигура из visual.geometry), что происходит с целью (playMotion)
// и как выглядит сбой (playBackfire).

import * as THREE from 'three';

export function createForms(stage) {
  const {
    glowMat, temp, onGround, player, ease, wait, tween, tint, particles, chest, lightning, above, combat, areaOf, scene,
    bookPos,
  } = stage;

  async function playForm(v, from, to) {
    const color = new THREE.Color(v.color);
    const s = v.scale;
    const dir = to.clone().sub(from);
    switch (v.geometry) {
      case 'projectile':
      case 'sphere': {
        const big = v.geometry === 'sphere';
        const ball = new THREE.Mesh(new THREE.SphereGeometry((big ? 0.55 : 0.28) * s, 20, 14), glowMat(color));
        const light = new THREE.PointLight(color, 30, 8);
        ball.add(light);
        await temp(ball, big ? 0.9 : 0.45, (k, m) => {
          m.position.copy(from).lerp(to, k);
          if (big) m.position.y += Math.sin(k * Math.PI) * 2;
        });
        break;
      }
      case 'beam': {
        const len = dir.length();
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.12 * s, len, 12), glowMat(color));
        beam.position.copy(from).add(dir.clone().multiplyScalar(0.5));
        beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
        await temp(beam, 0.45, (k, m) => {
          m.material.opacity = 1 - k;
          m.scale.x = m.scale.z = 1 + k * 1.5;
        });
        break;
      }
      case 'cone': {
        const len = dir.length();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6 * s, len, 24, 1, true), glowMat(color, 0.35));
        cone.material.side = THREE.DoubleSide;
        cone.position.copy(from).add(dir.clone().multiplyScalar(0.5));
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize().negate());
        await temp(cone, 0.5, (k, m) => (m.material.opacity = 0.4 * (1 - k)));
        break;
      }
      case 'wall': {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.4 * s, 0.4), glowMat(color, 0.6));
        const base = onGround(to);
        wall.position.copy(base);
        wall.lookAt(player.group.position.x, base.y, player.group.position.z);
        temp(wall, 1.8, (k, m) => {
          m.position.y = base.y - 1.2 * s + ease(Math.min(1, k * 4)) * 2.4 * s;
          m.material.opacity = k > 0.7 ? 0.6 * (1 - (k - 0.7) / 0.3) : 0.6;
        });
        await wait(0.3);
        break;
      }
      case 'ring': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 8, 48), glowMat(color));
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(onGround(to, 0.3));
        await temp(ring, 0.6, (k, m) => {
          m.scale.setScalar(0.3 + ease(k) * 6 * s);
          m.material.opacity = 1 - k;
        });
        break;
      }
      case 'aura': {
        const aura = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glowMat(color, 0.3));
        aura.position.copy(onGround(to, 1));
        await temp(aura, 0.7, (k, m) => {
          m.scale.setScalar(0.5 + ease(k) * 6 * s);
          m.material.opacity = 0.35 * (1 - k);
        });
        break;
      }
      case 'glyph': {
        const glyph = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.2, 6), glowMat(color));
        glyph.material.side = THREE.DoubleSide;
        glyph.rotation.x = -Math.PI / 2;
        glyph.position.copy(onGround(to, 0.06));
        await temp(glyph, 0.9, (k, m) => {
          m.rotation.z = k * 3;
          m.material.opacity = 0.4 + Math.abs(Math.sin(k * 12)) * 0.6;
        });
        break;
      }
      default: {
        const burst = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), glowMat(color, 0.7));
        burst.position.copy(to);
        await temp(burst, 0.35, (k, m) => {
          m.scale.setScalar(0.2 + k * 1.6 * s);
          m.material.opacity = 0.7 * (1 - k);
        });
      }
    }
  }

  // ---------- движения действий (что происходит с целью) ----------
  async function playMotion(motion, e, color) {
    const g = e.group;
    const away = g.position.clone().sub(player.group.position).setY(0).normalize();
    const home = g.position.clone();
    switch (motion) {
      case 'push-out':
      case 'pull-in': {
        const d = away.multiplyScalar(motion === 'push-out' ? 2.2 : -2.2);
        return tween(1.1, (k) => g.position.copy(home).addScaledVector(d, Math.sin(Math.min(1, k * 1.6) * Math.PI / 2) * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4)));
      }
      case 'float-up':
        return tween(1.4, (k) => (g.position.y = home.y + Math.sin(k * Math.PI) * 2.2));
      case 'crystallize':
        return tint(e, 0xbfefff, 2.2);
      case 'flicker':
        particles(chest(g.position), 0xff7a2a, { n: 30, speed: 2, up: 3, spread: 0.6, life: 1.2 });
        return tint(e, 0xff6a2a, 1.4);
      case 'zigzag':
        lightning(above(g.position, 9), chest(g.position), color);
        return tween(0.5, (k) => (g.position.x = home.x + Math.sin(k * 60) * 0.12 * (1 - k)));
      case 'rise':
        return particles(above(g.position, 0.3), 0x8cff9a, { n: 40, speed: 2.5, up: 4, spread: 0.4, life: 1.3 });
      case 'wrap': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.07, 6, 32), glowMat(color));
        ring.rotation.x = Math.PI / 2;
        return temp(ring, 1.5, (k, m) => {
          m.position.copy(above(g.position, 0.3 + (k * 4 % 1) * 1.6));
          m.material.opacity = 1 - k;
        });
      }
      case 'blink': {
        // Телепорт-лайт из плана: обмен позициями с эффектом.
        const a = player.group.position.clone();
        particles(chest(a), color, { n: 50, speed: 3 });
        particles(chest(home), color, { n: 50, speed: 3 });
        player.group.position.copy(home);
        g.position.copy(a);
        if (e.core) combat.enemies.place(e.core, ...areaOf(a)); // враг правда переносится, а не только картинка
        return wait(0.2);
      }
      case 'expand':
        return tween(1.2, (k) => g.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.4));
      case 'burst':
        particles(chest(g.position), color, { n: 60, speed: 6 });
        return tween(0.4, (k) => (g.position.x = home.x + Math.sin(k * 70) * 0.2 * (1 - k)));
      case 'drag':
        return tween(1.6, (k) => (g.rotation.z = Math.sin(k * 6) * 0.12 * (1 - k)));
      case 'streak': {
        const side = new THREE.Vector3(-away.z, 0, away.x).multiplyScalar(1.5);
        return tween(0.5, (k) => g.position.copy(home).addScaledVector(side, Math.sin(k * Math.PI)));
      }
      case 'hold': {
        const shield = new THREE.Mesh(new THREE.SphereGeometry(1.4, 24, 16), glowMat(color, 0.25));
        return temp(shield, 2, (k, m) => {
          m.position.copy(above(g.position, 1));
          m.material.opacity = 0.3 * (1 - k * k);
        });
      }
      default:
        return Promise.resolve();
    }
  }

  // ---------- побочные эффекты ----------
  async function playBackfire(id, target) {
    const p = chest(player.group.position);
    switch (id) {
      case 'rune_scatter':
        for (const c of [0xff6a2a, 0x7fd6ff, 0xc9a7ff, 0x6fe07a]) particles(p, c, { n: 18, speed: 5 });
        return wait(0.6);
      case 'steam_burst':
        return particles(p, 0xf0f4f8, { n: 120, speed: 2.5, size: 0.5, up: 2, life: 2 });
      case 'wild_mutation': {
        const at = target?.group.position ?? player.group.position;
        for (let i = 0; i < 5; i++) {
          const m = new THREE.Group();
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.35), new THREE.MeshStandardMaterial({ color: 0xf2e8d0 }));
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd64545 }));
          stem.position.y = 0.17;
          cap.position.y = 0.33;
          m.add(stem, cap);
          m.position.copy(onGround(new THREE.Vector3(at.x + (Math.random() - 0.5) * 2, 0, at.z + (Math.random() - 0.5) * 2)));
          m.userData.mushroom = true;
          scene.add(m);
          tween(0.4, (k) => m.scale.setScalar(ease(k)));
        }
        return wait(0.4);
      }
      case 'static_jam':
        particles(p, 0xc9a7ff, { n: 40, speed: 3 });
        return tween(0.8, (k) => (player.group.position.x += Math.sin(k * 80) * 0.02));
      case 'overload':
        particles(bookPos(), 0xff3030, { n: 40, speed: 3 });
        return tint(player, 0xff5a2a, 1.2);
      case 'self_harm':
        return tint(player, 0xff3030, 1);
      case 'exhaustion':
        return tween(1.2, (k) => (player.group.scale.y = 1 - Math.sin(k * Math.PI) * 0.35));
      case 'enemy_buffed':
        if (target) {
          particles(chest(target.group.position), 0xffe680, { n: 40, speed: 2, up: 3 });
          return tint(target, 0xffd84a, 1.5);
        }
        return;
      case 'empty_echo': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 48), glowMat(0x8b93a7));
        ring.rotation.x = Math.PI / 2;
        ring.position.copy(above(player.group.position, 1.2));
        return temp(ring, 0.8, (k, m) => {
          m.scale.setScalar(0.5 + k * 3);
          m.material.opacity = 1 - k;
        });
      }
      default:
        return particles(p, 0x8b93a7, { n: 30, speed: 2 });
    }
  }

  return { playForm, playBackfire, playMotion };
}
