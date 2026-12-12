// Ярость воина (этап О4): пока горит усиление (warrior.json → inner), от воина постоянно исходит жар —
// пульсирующая аура, кольцо у ног и угли, которые поднимаются вокруг тела и гаснут вверху.
//
// Вид — из чисел warrior.json → inner.look (цвета, сколько углей, как высоко, как часто пульсирует), сила
// усиления делает ярость ярче. Без новых объектов в кадре: один набор частиц с готовым буфером и две
// фигуры, созданные один раз; выключено — группа скрыта и ничего не считается (docs/world/performance.md).

import * as THREE from 'three';

/** look — warrior.json → inner.look. Возвращает группу (прикрепить к воину) и update/set для сцены. */
export function createRage(look) {
  const group = new THREE.Group();
  group.visible = false;
  const color = new THREE.Color(look.color);
  const core = new THREE.Color(look.core);

  // Аура: открытый конус вокруг тела, сужается кверху — как жар, поднимающийся от воина.
  // Яркая у ног и гаснет кверху: при сложении цветов чёрная вершина не видна, так что градиент — цветами вершин.
  const auraGeo = new THREE.CylinderGeometry(look.radius * 0.55, look.radius, look.height, 24, 4, true);
  const ys = auraGeo.attributes.position;
  const shade = new Float32Array(ys.count * 3);
  for (let i = 0; i < ys.count; i++) {
    const k = Math.pow(1 - (ys.getY(i) / look.height + 0.5), 1.6); // 1 внизу → 0 вверху
    shade[i * 3] = shade[i * 3 + 1] = shade[i * 3 + 2] = k;
  }
  auraGeo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  const auraMat = new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const aura = new THREE.Mesh(auraGeo, auraMat);
  aura.position.y = look.height / 2;
  // Кольцо у ног: пульсирует вместе с аурой.
  const ringMat = new THREE.MeshBasicMaterial({ color: core, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(look.radius * 0.8, look.radius * 1.15, 32), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;

  // Угли: у каждого свой угол, скорость и место на пути вверх; дошёл до верха — начинает снизу.
  const n = look.embers;
  const pos = new Float32Array(n * 3);
  const angle = new Float32Array(n);
  const spin = new Float32Array(n);
  const phase = new Float32Array(n);
  const speed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    angle[i] = Math.random() * Math.PI * 2;
    spin[i] = (Math.random() - 0.5) * 2.4;
    phase[i] = Math.random();
    speed[i] = 0.6 + Math.random() * 0.8;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const emberMat = new THREE.PointsMaterial({ color: core, size: look.emberSize, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const embers = new THREE.Points(geo, emberMat);
  embers.frustumCulled = false; // буфер меняется каждый кадр — границы не пересчитываем

  group.add(aura, ring, embers);

  let target = 0; // сила, к которой идёт ярость (0 — погасить)
  let level = 0; // что показано сейчас: плавно разгорается и гаснет

  return {
    group,
    /** Сила усиления (inner → power): 0 — погасить, больше — ярче. */
    set(power) {
      target = power > 0 ? Math.min(look.maxGlow, power) : 0;
      if (target > 0) group.visible = true;
    },
    /** Каждый кадр: t — время сцены, dt — шаг. */
    update(t, dt) {
      if (!group.visible) return;
      level += (target - level) * Math.min(1, dt * look.fade);
      if (target === 0 && level < 0.02) {
        level = 0;
        group.visible = false;
        return;
      }
      const pulse = 0.75 + 0.25 * Math.sin(t * look.pulse);
      auraMat.opacity = look.aura * level * pulse;
      ringMat.opacity = look.aura * 1.4 * level * pulse;
      aura.scale.set(1 + 0.06 * Math.sin(t * look.pulse * 1.7), 1, 1 + 0.06 * Math.cos(t * look.pulse * 1.3));
      ring.scale.setScalar(1 + 0.12 * pulse);
      emberMat.opacity = Math.min(1, level);
      // Угли поднимаются по спирали и сходятся к макушке.
      for (let i = 0; i < n; i++) {
        phase[i] += (dt * look.rise * speed[i]) / look.height;
        if (phase[i] > 1) phase[i] -= 1;
        angle[i] += spin[i] * dt;
        const h = phase[i];
        const r = look.radius * (1 - h * 0.6) * (0.7 + 0.3 * Math.sin(angle[i] * 3 + t));
        pos[i * 3] = Math.cos(angle[i]) * r;
        pos[i * 3 + 1] = h * look.height;
        pos[i * 3 + 2] = Math.sin(angle[i]) * r;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
