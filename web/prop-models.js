// 3D-модели объектов долины для песочницы: поле webModel в data/props.json (.glb из art/models).
// Модель ставится так же, как model в Unity (engine/unity/.../PropBuilder.cs): высота — как у фигур
// вида (kindHeight), основание на земле, середина над точкой, поворот modelYaw. Всё склеивается в одну
// геометрию с цветом в вершинах — как фигуры (partsGeometry), поэтому вид по-прежнему рисуется одним
// InstancedMesh. Не загрузилась модель (нет файла, Git LFS не скачал его) — вид остаётся фигурами.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { kindHeight } from './world/props.js';
import { mergeColored } from './models.js';

const DEG = Math.PI / 180;
/** Свечение (emissive у материала) — ярче цвет, как glow у фигур: свет в песочнице не настоящий. */
const GLOW_BOOST = 1.8;

/**
 * Загружает модели всех видов с webModel. base — папка моделей ('./art/models').
 * Возвращает Map: id вида → BufferGeometry (позиция, нормаль, цвет).
 */
export async function loadPropModels(base, kinds) {
  const loader = new GLTFLoader();
  const out = new Map();
  await Promise.all(
    kinds
      .filter((k) => k.webModel)
      .map(async (kind) => {
        const url = `${base.replace(/\/$/, '')}/${kind.webModel}`;
        try {
          const gltf = await loader.loadAsync(url);
          out.set(kind.id, fitToKind(gltf.scene, kind));
        } catch (err) {
          console.warn(`Модель ${url} (вид ${kind.id}) не загрузилась — стоят фигуры.`, err);
        }
      }),
  );
  return out;
}

/** Сцена glTF → одна геометрия, подогнанная под вид. */
function fitToKind(scene, kind) {
  scene.updateMatrixWorld(true);
  const items = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const mat = mats[0];
    const color = mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1);
    // Светящееся: цвет свечения вместо цвета вершин не берём — он и так в вершинах, просто ярче.
    if (mat.emissive && mat.emissive.getHex() !== 0) color.multiplyScalar(GLOW_BOOST);
    let geometry = o.geometry;
    if (!geometry.attributes.color) {
      geometry = geometry.clone();
      const n = geometry.attributes.position.count;
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    }
    // У модели со скелетом (манекен в T-позе) берём позу привязки: матрица узла сетки.
    items.push({ geometry, matrix: o.matrixWorld, color });
  });
  const geo = mergeColored(items);
  if (kind.modelYaw) geo.rotateY(kind.modelYaw * DEG);
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  const size = box.getSize(new THREE.Vector3());
  const k = size.y > 1e-4 ? kindHeight(kind) / size.y : 1;
  const center = box.getCenter(new THREE.Vector3());
  geo.translate(-center.x, -box.min.y, -center.z);
  geo.scale(k, k, k);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
