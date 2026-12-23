// 3D-модели оружия в руке: поле mesh в data/weapons.json → art/models/<mesh>.glb (сборка — art/models/items/source).
// Ноль модели — середина хвата, клинок по +Y. Узлы tip и mid — остриё и середина клинка (искры, след удара).
// Материал ItemsGlow — клинок: его излучение сцена меняет при зачаровании, поэтому у каждого взятого в руку оружия он свой.
// Не загрузилась модель (нет файла, Git LFS не скачал его) — в руке остаётся фигура из models.js.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shareTextures } from './shared-textures.js';

const ROOT = './art/models';
const loader = shareTextures(new GLTFLoader()); // атлас общий с предметами долины
const cache = new Map(); // mesh → обещание сцены glTF (или null)
let atlas = null; // одна текстура на всё оружие

function load(mesh) {
  if (!cache.has(mesh)) {
    const url = `${ROOT}/${mesh}.glb`;
    cache.set(
      mesh,
      loader.loadAsync(url).then(
        (gltf) => gltf.scene,
        (err) => {
          console.warn(`Модель оружия ${url} не загрузилась — в руке фигура.`, err);
          return null;
        },
      ),
    );
  }
  return cache.get(mesh);
}

/** Модель оружия → { group, bladeMat, tip, mid, length } — как у makeSword (models.js) — или null: нет поля mesh или файла. */
export async function loadWeapon(weapon) {
  const scene = weapon.mesh ? await load(weapon.mesh) : null;
  if (!scene) return null;
  const group = scene.clone(true);
  let bladeMat = null;
  group.traverse((o) => {
    if (!o.isMesh) return;
    atlas ??= o.material.map;
    const mat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.6 });
    if (o.material.name === 'ItemsGlow') {
      // Излучение — цветом glow по рисунку клинка: светится сам клинок, а не ровная заливка.
      mat.emissiveMap = atlas;
      mat.emissive.set(weapon.glow ?? '#000000');
      mat.emissiveIntensity = weapon.glow ? 0.6 : 0;
      bladeMat ??= mat;
      o.material = bladeMat;
      mat !== bladeMat && mat.dispose();
    } else o.material = mat;
  });
  const point = (name) => group.getObjectByName(name) ?? group;
  return { group, bladeMat: bladeMat ?? new THREE.MeshStandardMaterial(), tip: point('tip'), mid: point('mid'), length: weapon.length };
}
