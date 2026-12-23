// Анимация каста: круг под ногами, руны вокруг мага, раскрытый гримуар; свет, стекающий на клинок.

import * as THREE from 'three';
import { CAT_COLOR, WEAK_COLOR } from './scene-look.js';

export function createCasting(stage) {
  const { glowMat, turnTo, above, player, scene, gear, tween, now, ease, pose, bookPos, particles, bladePoint, state } = stage;

  function runeTexture(rune) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 88;
    const g = c.getContext('2d');
    const col = rune.color ?? CAT_COLOR[rune.category] ?? '#ffffff';
    g.fillStyle = 'rgba(15,17,23,0.85)';
    g.strokeStyle = col;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(4, 4, 248, 80, 18);
    g.fill();
    g.stroke();
    g.fillStyle = col;
    g.font = '600 34px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(rune.name.length > 12 ? rune.name.slice(0, 11) + '…' : rune.name, 128, 46);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function magicCircle(color, amplifiers) {
    const g = new THREE.Group();
    const mats = [];
    const add = (geo, col, opacity = 0.9) => {
      const m = glowMat(col, 0);
      m.side = THREE.DoubleSide;
      m.userData.max = opacity;
      mats.push(m);
      g.add(new THREE.Mesh(geo, m));
    };
    add(new THREE.RingGeometry(1.32, 1.42, 64), color);
    add(new THREE.RingGeometry(0.88, 0.93, 64), color, 0.7);
    // Гексаграмма из двух треугольников.
    for (const rot of [0, Math.PI]) {
      const pts = [0, 1, 2, 3].map((i) => {
        const a = rot + Math.PI / 2 + (i * Math.PI * 2) / 3;
        return new THREE.Vector3(Math.cos(a) * 1.3, Math.sin(a) * 1.3, 0);
      });
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending });
      m.userData.max = 0.8;
      mats.push(m);
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m));
    }
    // Усилители — внешние кольца: по одному на каждую ступень шкалы.
    // Бирюзовые — усиление, фиолетовые — ослабление.
    let ring = 0;
    for (const { level } of amplifiers) {
      const col = new THREE.Color(level > 0 ? CAT_COLOR.amplifier : WEAK_COLOR);
      for (let j = 0; j < Math.abs(level); j++, ring++) {
        add(new THREE.RingGeometry(1.62 + ring * 0.2, 1.67 + ring * 0.2, 64), col, level > 0 ? 0.8 : 0.5);
      }
    }
    g.rotation.x = -Math.PI / 2;
    g.userData.mats = mats;
    return g;
  }

  /**
   * Каст из гримуара: маг поднимает книгу, она раскрывается и страницы светятся цветом энергии,
   * под ногами — круг, руны цепочки по очереди вспыхивают вокруг и в конце втягиваются в книгу.
   * Длительность — castTime из ядра (усилители её меняют). aimAt = null — не поворачиваться.
   */
  async function playCasting(result, runes, aimAt) {
    const fail = !result.visual;
    const color = new THREE.Color(fail ? '#ff6b6b' : result.visual.color);
    const dur = Math.min(3, Math.max(0.3, result.castTime));
    state.castingNow = true;
    if (aimAt) turnTo(aimAt);

    const circle = magicCircle(color, fail ? [] : result.visual.amplifiers);
    circle.position.copy(above(player.group.position, 0.04));
    scene.add(circle);
    const light = new THREE.PointLight(color, 0, 6);
    scene.add(light);

    const n = Math.max(1, runes.length);
    const sprites = runes.map((rune, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: runeTexture(rune), transparent: true, opacity: 0, depthWrite: false }));
      sp.scale.set(1.05, 0.36, 1);
      sp.userData.angle = (i / n) * Math.PI * 2;
      sp.userData.appear = (i / n) * 0.65;
      scene.add(sp);
      return sp;
    });
    // От 1-го лица руны кружат перед магом, а не сквозь камеру.
    const first = state.view === 'first';
    const base = first
      ? player.group.position.clone().add(new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw)).multiplyScalar(2.6))
      : player.group.position.clone();
    const orbit = first ? 0.9 : 1.5;
    const pages = gear.book.pageMat.emissive;

    await tween(dur, (k) => {
      const t = now();
      circle.rotation.z = t * 1.5;
      // Нестабильное заклинание видно в анимации (vision §9): круг дрожит, тем сильнее, чем ниже стабильность.
      const shake = result.visual?.unstable ?? 0;
      if (shake > 0) circle.position.x = player.group.position.x + Math.sin(t * 47) * 0.12 * shake;
      circle.scale.setScalar(0.6 + ease(Math.min(1, k * 2)) * 0.4);
      for (const m of circle.userData.mats) {
        const flicker = fail ? 0.5 + Math.abs(Math.sin(t * 25)) * 0.5 : 1;
        m.opacity = m.userData.max * Math.min(1, k * 3) * flicker;
      }
      // Книга: поднять (первые 30%), раскрыть, страницы разгораются.
      pose.cast = Math.min(1, k / 0.3);
      pose.bookOpen = Math.min(1, Math.max(0, (k - 0.15) / 0.3));
      pages.copy(color).multiplyScalar(Math.min(1, k * 1.5) * (fail ? Math.abs(Math.sin(t * 25)) : 1));
      light.position.copy(bookPos()).y += 0.3;
      light.intensity = k * 20;
      // Руны кружат вокруг мага и загораются по очереди.
      sprites.forEach((sp) => {
        const local = Math.max(0, (k - sp.userData.appear) / 0.2);
        const a = sp.userData.angle + t * 1.2;
        sp.position.set(base.x + Math.cos(a) * orbit, 1.6 + Math.sin(t * 3 + sp.userData.angle) * 0.12, base.z + Math.sin(a) * orbit);
        sp.material.opacity = Math.min(1, local);
        sp.scale.set(1.05 * (0.6 + Math.min(1, local) * 0.4), 0.36 * (0.6 + Math.min(1, local) * 0.4), 1);
      });
    });

    // Руны втягиваются в книгу (или разлетаются, если цепочка неверна).
    const into = bookPos();
    const starts = sprites.map((sp) => sp.position.clone());
    const dirs = sprites.map(() => new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6));
    await tween(fail ? 0.5 : 0.18, (k) => {
      sprites.forEach((sp, i) => {
        if (fail) sp.position.copy(starts[i]).addScaledVector(dirs[i], k);
        else sp.position.copy(starts[i]).lerp(into, ease(k));
        sp.material.opacity = 1 - k;
      });
    });
    sprites.forEach((sp) => {
      scene.remove(sp);
      sp.material.map.dispose();
      sp.material.dispose();
    });
    if (!fail) particles(into, color, { n: 20, speed: 2.5, up: 1 });

    state.castingNow = false;
    // Круг гаснет, книга закрывается и опускается уже после срыва — не ждём.
    tween(0.6, (k) => {
      for (const m of circle.userData.mats) m.opacity = m.userData.max * (1 - k);
      light.intensity = 20 * (1 - k);
      pages.copy(color).multiplyScalar(1 - k);
      pose.bookOpen = 1 - ease(k);
      pose.cast = 1 - ease(k);
    }).then(() => {
      scene.remove(circle, light);
      circle.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    });
  }

  /** Заклинание «На оружие»: свет стекает со страниц гримуара на клинок. */
  async function playImbue(color) {
    const c = new THREE.Color(color);
    const from = bookPos();
    const motes = Array.from({ length: 7 }, (_, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), glowMat(c));
      m.userData.delay = i * 0.05;
      scene.add(m);
      return m;
    });
    await tween(0.55, (k) => {
      for (const m of motes) {
        const local = Math.min(1, Math.max(0, (k - m.userData.delay) / 0.6));
        const to = bladePoint();
        m.position.copy(from).lerp(to, ease(local));
        m.position.y += Math.sin(local * Math.PI) * 0.4;
        m.material.opacity = 1 - local * 0.5;
      }
    });
    for (const m of motes) {
      scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    for (let i = 0; i < 4; i++) particles(bladePoint(), c, { n: 10, speed: 2, up: 2 });
  }

  return { playCasting, playImbue };
}
