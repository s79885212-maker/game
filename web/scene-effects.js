// Кирпичики эффектов: анимации по времени (tween), вспышки частиц, молния,
// окраска цели, всплывающий текст. Из них собираются заклинания и удары.

import * as THREE from 'three';
import { placeLabel } from './labels.js';

export function createEffects(stage) {
  const { scene, labelsEl } = stage;

  const tweens = [];
  const now = () => performance.now() / 1000;
  function tween(dur, fn) {
    return new Promise((resolve) => tweens.push({ t0: now(), dur, fn, resolve }));
  }
  const wait = (s) => tween(s, () => {});
  const ease = (k) => 1 - (1 - k) ** 3;

  function temp(mesh, dur, fn) {
    scene.add(mesh);
    return tween(dur, (k) => fn(k, mesh)).then(() => {
      scene.remove(mesh);
      mesh.geometry?.dispose();
      mesh.material?.dispose();
    });
  }

  function glowMat(color, opacity = 0.9) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  function particles(pos, color, { n = 40, speed = 4, life = 0.9, size = 0.18, up = 1, spread = 1 } = {}) {
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(n * 3);
    const vel = [];
    for (let i = 0; i < n; i++) {
      arr.set([pos.x, pos.y, pos.z], i * 3);
      vel.push(new THREE.Vector3((Math.random() - 0.5) * spread, Math.random() * up, (Math.random() - 0.5) * spread).normalize().multiplyScalar(speed * (0.4 + Math.random())));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    let last = 0;
    return temp(pts, life, (k) => {
      const dt = (k - last) * life;
      last = k;
      const p = geo.attributes.position;
      for (let i = 0; i < n; i++) {
        vel[i].y -= 6 * dt;
        p.setXYZ(i, p.getX(i) + vel[i].x * dt, p.getY(i) + vel[i].y * dt, p.getZ(i) + vel[i].z * dt);
      }
      p.needsUpdate = true;
      pts.material.opacity = 1 - k;
    });
  }

  function lightning(from, to, color) {
    const pts = [];
    const segs = 10;
    for (let i = 0; i <= segs; i++) {
      const p = from.clone().lerp(to, i / segs);
      if (i > 0 && i < segs) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8));
      pts.push(p);
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true }));
    return temp(line, 0.45, (k, m) => (m.material.opacity = 1 - k));
  }

  function tint(e, color, dur) {
    const c = new THREE.Color(color);
    return tween(dur, (k) => {
      const f = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      e.mat.color.copy(e.baseColor).lerp(c, Math.max(0, f));
    });
  }

  function tintSurface(e, color, dur) {
    if (!e.patch) return Promise.resolve();
    const c = new THREE.Color(color);
    return tween(dur, (k) => {
      const flicker = 0.75 + Math.sin(k * 40) * 0.25;
      const f = (k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9) * flicker;
      e.patch.material.color.copy(e.surfaceBase).lerp(c, Math.max(0, f));
    });
  }

  /** Шаг всех идущих анимаций; закончилась — её обещание выполнено. */
  function updateTweens(t) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const k = Math.min(1, (t - tw.t0) / tw.dur);
      tw.fn(k);
      if (k >= 1) {
        tweens.splice(i, 1);
        tw.resolve();
      }
    }
  }

  // ---------- подписи и всплывающий текст ----------
  const floats = [];
  function floatText(pos, text, color = '#fff', small = false) {
    const el = document.createElement('div');
    el.className = 'float' + (small ? ' small' : '');
    el.textContent = text;
    el.style.color = color;
    labelsEl.appendChild(el);
    floats.push({ el, pos: pos.clone(), t0: now(), life: 1.4 });
  }

  const tmp = new THREE.Vector3();
  /** Всплывающие подписи поднимаются и гаснут. */
  function updateFloats(t) {
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      const k = (t - f.t0) / f.life;
      if (k >= 1) {
        f.el.remove();
        floats.splice(i, 1);
        continue;
      }
      const [x, y] = stage.project(tmp.copy(f.pos).setY(f.pos.y + k * 1.2));
      placeLabel(f.el, x, y, true, '-50%');
      f.el.style.opacity = String(Math.round((1 - k * k) * 20) / 20);
    }
  }

  return {
    now, particles, floatText, tint, tween, ease, wait, glowMat, temp, lightning, tintSurface, updateTweens, updateFloats,
  };
}
