// 3D-модели объектов долины для песочницы: поле webModel в data/props.json (.glb из art/models) и уровни
// подробности webLods (дальше from метров — другая, проще), или набор modelSet — природа из npm run models
// (несколько вариантов вида, у каждого свои уровни; какой вариант у объекта — propVariant по его месту). Модель ставится так же, как model в Unity
// (engine/unity/.../PropBuilder.cs), по modelFit: "height" — высота как у фигур вида (kindHeight), основание
// на земле, середина над точкой; "origin" — как сделана, в метрах, её ноль — точка на земле. Поворот — modelYaw.
//
// Всё склеивается в одну геометрию — как фигуры (partsGeometry), поэтому уровень вида рисуется одним
// InstancedMesh. Модель без текстуры — цвет материалов уходит в цвет вершин; с текстурой (дома из набора
// зданий: один атлас на все детали) — остаются UV, а текстура одна на все модели, что на неё ссылаются.
// Бегущая вода (водопад): материал с extras.flow — отдельный слой со своей картинкой (поле water), её двигает flowMaterial.
// Долина открывается с дальними уровнями, подробные догружаются по расстоянию (loadPropModels, model-stream.js).
// Не загрузилась модель (нет файла, Git LFS не скачал его) — вид остаётся фигурами.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { kindHeight, kindModelVariants } from './world/props.js';
import { mergeColored } from './models.js';
import { shareTextures } from './shared-textures.js';

const DEG = Math.PI / 180;
/** Свечение (emissive у материала) — ярче цвет, как glow у фигур: свет в песочнице не настоящий. */
const GLOW_BOOST = 1.8;

/**
 * Модели всех видов: webModel (и webLods) или набор modelSet (природа из npm run models: варианты × уровни).
 * base — папка моделей ('./art/models'). Возвращает { models, load }.
 * models — Map: id вида → варианты, у каждого — уровни по возрастанию from: [[{ from, ready, geometry, map, foliage, water }]].
 * map — текстура (одна на все модели с этим файлом атласа) или null — цвет в вершинах; water — { geometry, map }
 * бегущей воды уровня или null. Первый уровень — from 0.
 * Сразу грузится только самый дальний (простой) уровень варианта; остальные — ready: false, пока долина не позовёт
 * load(level), когда маг подойдёт (model-stream.js). Дальний не загрузился — берём следующий, поближе; не загрузился
 * ни один — варианта нет, ни одного варианта — вида в Map нет (фигуры). Один файл грузится один раз.
 */
export async function loadPropModels(base, kinds) {
  const loader = shareTextures(new GLTFLoader());
  const root = base.replace(/\/$/, '');
  const cache = new Map(); // id вида + файл → обещание модели
  const sources = new Map(); // уровень → { kind, file }: откуда его грузить
  const loadFile = (kind, file) => {
    const key = `${kind.id}|${file}`;
    if (!cache.has(key)) {
      const url = `${root}/${file}.glb`;
      cache.set(
        key,
        loader.loadAsync(url).then(
          (gltf) => fitToKind(gltf, kind),
          (err) => {
            console.warn(`Модель ${url} (вид ${kind.id}) не загрузилась.`, err);
            return null;
          },
        ),
      );
    }
    return cache.get(key);
  };
  const load = async (level) => {
    const { kind, file } = sources.get(level);
    const model = await loadFile(kind, file);
    if (model) Object.assign(level, model, { ready: true });
    else level.failed = true;
    return level.ready;
  };
  const models = new Map();
  await Promise.all(
    kinds.map(async (kind) => {
      const variants = await Promise.all(
        kindModelVariants(kind).map(async (files) => {
          const levels = files.map(({ file, from }) => {
            const level = { from, ready: false };
            sources.set(level, { kind, file });
            return level;
          });
          for (let i = levels.length - 1; i >= 0; i--) if (await load(levels[i])) return levels;
          return null;
        }),
      );
      const found = variants.filter(Boolean);
      if (found.length) models.set(kind.id, found);
    }),
  );
  return { models, load };
}

/** Сцена glTF → { geometry, map, foliage, water }: одна геометрия, поставленная по modelFit вида. */
function fitToKind(gltf, kind) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const all = [];
  scene.traverse((o) => o.isMesh && all.push(o));
  const firstMat = (o) => (Array.isArray(o.material) ? o.material[0] : o.material);
  // Вода (материал с extras.flow) — отдельно: у неё своя картинка, прозрачность и движение.
  const flowing = all.filter((o) => firstMat(o)?.userData?.flow);
  const meshes = flowing.length ? all.filter((o) => !flowing.includes(o)) : all;
  const map = firstMat(meshes[0])?.map ?? null;
  // Текстура остаётся, только если она у всех частей одна (набор зданий: один атлас) — иначе цвет в вершинах.
  // Сравнение по картинке: загрузчик может дать каждой детали свою копию текстуры одного файла.
  const img = (t) => t?.source ?? t?.image;
  const textured = map && meshes.every((o) => img(firstMat(o)?.map) === img(map));
  // Природа (npm run models): листья — материал с extras.foliage (вырез по альфе, ветер), у коры атлас тот же.
  const foliage = textured && meshes.some((o) => firstMat(o)?.userData?.foliage);
  const geo = textured ? texturedGeometry(meshes, firstMat, foliage) : coloredGeometry(meshes, firstMat);
  if (kind.modelYaw) geo.rotateY(kind.modelYaw * DEG);
  if (kind.modelFit !== 'origin') {
    geo.computeBoundingBox();
    const box = geo.boundingBox;
    const size = box.getSize(new THREE.Vector3());
    const k = size.y > 1e-4 ? kindHeight(kind) / size.y : 1;
    const center = box.getCenter(new THREE.Vector3());
    geo.translate(-center.x, -box.min.y, -center.z);
    geo.scale(k, k, k);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  let water = null;
  if (flowing.length) {
    // Вода стоит как сделана — вместе с остальной моделью (modelFit: origin).
    const g = texturedGeometry(flowing, firstMat, false);
    if (kind.modelYaw) g.rotateY(kind.modelYaw * DEG);
    g.computeBoundingSphere();
    water = { geometry: g, map: firstMat(flowing[0]).map };
  }
  return { geometry: geo, map: textured ? map : null, foliage, water };
}

/** Части без текстуры: цвет материала → цвет вершин (как у фигур). */
function coloredGeometry(meshes, firstMat) {
  const items = meshes.map((o) => {
    const mat = firstMat(o);
    const color = mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1);
    // Светящееся: цвет свечения вместо цвета вершин не берём — он и так в вершинах, просто ярче.
    const glows = !!mat.emissive && mat.emissive.getHex() !== 0;
    if (glows) color.multiplyScalar(GLOW_BOOST);
    let geometry = o.geometry;
    if (!geometry.attributes.color) {
      geometry = geometry.clone();
      const n = geometry.attributes.position.count;
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    }
    // У модели со скелетом (манекен в T-позе) берём позу привязки: матрица узла сетки.
    return { geometry, matrix: o.matrixWorld, color, glow: glows ? 1 : 0 };
  });
  return mergeColored(items);
}

/**
 * Части с одной текстурой: позиция, нормаль, UV и цвет вершин — свой у модели (природа: светотень кроны) или белый
 * (дома из атласа: цвет уже в текстуре). Оттенок экземпляра умножается на него. sway — 1 у листьев (материал extras.foliage), 0 у коры:
 * ветер в шейдере качает только листву (foliageMaterial).
 */
function texturedGeometry(meshes, firstMat, foliage) {
  const indexed = meshes.every((o) => o.geometry.index);
  // Есть светящееся — атрибут glow у всех частей: склейке нужны одинаковые атрибуты (models.js → glowMaterial).
  const anyGlow = meshes.some((o) => (firstMat(o)?.emissive?.getHex() ?? 0) !== 0);
  const parts = meshes.map((o) => {
    const src = o.geometry;
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) if (src.attributes[name]) g.setAttribute(name, src.attributes[name].clone());
    if (indexed) g.setIndex(src.index.clone());
    g.applyMatrix4(o.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    const own = foliage ? src.attributes.color : null;
    const lit = firstMat(o)?.emissive; // светящееся (пламя, кристалл) — ярче цвета атласа, как у моделей без текстуры
    const col = new Float32Array(n * 3).fill(lit && lit.getHex() !== 0 ? GLOW_BOOST : 1);
    if (own) for (let i = 0; i < n; i++) (col[i * 3] = own.getX(i)), (col[i * 3 + 1] = own.getY(i)), (col[i * 3 + 2] = own.getZ(i));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('sway', new THREE.BufferAttribute(new Float32Array(n).fill(firstMat(o)?.userData?.foliage ? 1 : 0), 1));
    if (anyGlow) g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(lit && lit.getHex() !== 0 ? 1 : 0), 1));
    // Своего света у общего материала днём нет: светящимся граням — нормаль вверх, чтобы на теневой стороне они не гасли.
    if (lit && lit.getHex() !== 0) for (let i = 0; i < n; i++) g.attributes.normal.setXYZ(i, 0, 1, 0);
    return g;
  });
  if (parts.length === 1) return parts[0];
  const merged = mergeGeometries(indexed ? parts : parts.map((g) => g.toNonIndexed()));
  for (const g of parts) g.dispose();
  return merged;
}
