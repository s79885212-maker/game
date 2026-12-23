// Вид воды в долине: отражение берегов и неба, прозрачное мелководье, блики, пена и рябь по течению.
// Только картинка: уровень, глубину, брод и метки считает мир (src/world/terrain.ts, walk.ts).
//
// Формулы — engine/unity/.../Shaders/WaterMath.hlsl: тот же файл читает шейдер Unity (ToonWater), здесь слова HLSL
// меняются на GLSL. Течение, бурление и расстояние до берега — src/world/water-look.ts, тоже общие с Unity.
// Цвета и числа — data/look.json → water, нагрузка — data/render.json → water.
//
// Отражение — второй снимок долины, перевёрнутый камерой под гладью, в уменьшенную картинку. Гладь вся на одном уровне
// (кроме ручья на плато), поэтому снимок точный и нужен один: для ближайшей к камере воды. Снимается, только когда вода
// в кадре и ближе render.water.reflection.until метров; дальше и на слабых машинах вода отражает одно небо.
// Прозрачность — снимок уже нарисованного кадра (дно, камни): сквозь рябь он чуть сдвигается, это и есть преломление.

import * as THREE from 'three';
import { waterLookMap } from './world/water-look.js';

/** Сколько камней и ног в воде получают кольцо пены (ближайшие к камере). Первое место — герой. */
const RINGS = 8;

/** HLSL → GLSL: файл написан словами, у которых есть точная пара. */
export function hlslToGlsl(text) {
  return text
    .replace(/\bfloat([234])\b/g, 'vec$1')
    .replace(/\blerp\b/g, 'mix')
    .replace(/\bfrac\b/g, 'fract')
    .replace(/\bsaturate\(/g, 'wtSaturate(')
    .replace('// ---------- шум ----------', 'float wtSaturate(float x) { return clamp(x, 0.0, 1.0); }\n');
}

const VERTEX = /* glsl */ `
uniform mat4 uMirror;
varying vec3 vWorld;
varying vec4 vMirror;
varying vec4 vClip;
varying float vAway;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vMirror = uMirror * w;
  vec4 v = viewMatrix * w;
  vAway = -v.z;
  gl_Position = projectionMatrix * v;
  vClip = gl_Position;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap, uDepth, uMirrorTex, uScene;
uniform vec4 uRect;        // сцена → uv карт: сдвиг x, z, 1/размер; w — уровень глади, для которого снято отражение
uniform vec4 uOn;          // x — есть отражение, y — есть снимок кадра, z — до скольких метров мелочь, w — время
uniform vec4 uRipple;      // размер м, скорость, сила, блёстки
uniform vec4 uReflect;     // сила, доля отражения при взгляде сверху, степень, размытие рябью
uniform vec4 uBody;        // deepAt, непрозрачность у берега и на глубине, мягкая кромка м
uniform vec4 uFoam;        // ширина м, сила, сдвиг дна рябью м, сетка на дне
uniform vec3 uFoamColor, uShallow, uDeep, uMurkShallow, uMurkDeep, uHorizon, uZenith, uSunDir, uSun, uLight, uFogColor;
uniform vec2 uFog;
uniform float uClear;      // до этой глубины вода прозрачна, м
uniform vec4 uRings[${RINGS}];
varying vec3 vWorld;
varying vec4 vMirror;
varying vec4 vClip;
varying float vAway;

vec3 toLinear(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, step(c, vec3(0.04045))); }

void main() {
  vec2 uv = (vWorld.xz + uRect.xy) * uRect.z;
  // Узел карты — центр пикселя.
  vec2 at = uv + 0.5 / vec2(textureSize(uDepth, 0));
  float depth = texture2D(uDepth, at).r;
  if (depth <= 0.0) discard; // гладь продлена на сушу — там её не видно
  // На обрыве редкая сетка тянет гладь скатом от ручья к чаше: там падает водопад, ската не рисуем.
  vec3 lean = cross(dFdx(vWorld), dFdy(vWorld));
  if (abs(lean.y) < 0.9 * length(lean)) discard;
  vec4 map = texture2D(uMap, at);
  float t = uOn.w;
  vec2 p = vWorld.xz + uRect.xy; // координаты области: рябь не зависит от начала сцены
  vec2 flow = WtFlow(map);
  float churn = WtChurn(map);
  float murk = WtMurk(map);
  float shore = min(WtShore(map), depth / 0.12);

  vec3 toEye = cameraPosition - vWorld;
  float away = length(toEye);
  vec3 view = toEye / away;
  float fine = 1.0 - smoothstep(uOn.z * 0.35, uOn.z, away);
  vec2 slope = WtRipple(p, flow, t, uRipple.x, uRipple.y, fine);
  slope *= WtPower(uRipple.z, depth, churn, length(flow), away);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float ndv = clamp(dot(n, view), 0.0, 1.0);

  // Что сквозь воду: снимок кадра, сдвинутый рябью (у берега не сдвигаем — иначе кромка рвётся).
  vec2 screen = vClip.xy / vClip.w * 0.5 + 0.5;
  vec2 shift = slope * uFoam.z * min(depth, 1.5) / max(away, 1.0);
  vec3 through = uOn.y > 0.5 ? toLinear(texture2D(uScene, screen + shift).rgb) : vec3(0.0);

  // Отражение: небо, поверх него — перевёрнутый снимок долины.
  vec3 r = reflect(-view, n);
  vec3 mirror = mix(uHorizon, uZenith, pow(clamp(r.y, 0.0, 1.0), 0.6));
  if (uOn.x > 0.5) {
    vec2 m = vMirror.xy / vMirror.w + slope * uReflect.w * vec2(0.6, 1.0) / (1.0 + away * 0.03);
    vec4 shot = texture2D(uMirrorTex, m);
    float level = 1.0 - smoothstep(0.1, 0.4, abs(vWorld.y - uRect.w));
    mirror = mix(mirror, shot.rgb / max(shot.a, 0.001), shot.a * level);
  }

  float deep = WtDeep(depth, uBody.x);
  vec3 shallow = mix(uShallow, uMurkShallow, murk);
  vec3 body = mix(shallow, mix(uDeep, uMurkDeep, murk), deep);
  body *= uLight * WtCrest(slope, uSunDir.xz);
  float veil = mix(uBody.y, uBody.z, max(WtVeil(depth, uClear, uBody.x), murk * 0.55));
  float fres = WtFresnel(ndv, uReflect.y, uReflect.z, depth) * uReflect.x;

  vec3 h = normalize(uSunDir + view);
  float ndh = clamp(dot(n, h), 0.0, 1.0);
  float glow = pow(ndh, 90.0) * 0.35;
  float spark = WtSparkle(p, t, pow(ndh, 26.0), away) * uRipple.w;
  float net = WtNet(p, t, depth, murk, fine) * uFoam.w;

  // Вдали тонкая пена дрожала бы: полоса у берега не тоньше пары пикселей.
  float width = uFoam.x * (1.0 + away * 0.012);
  float foam = WtShoreFoam(p, shore, t, width, 1.0 - 0.75 * clamp(length(flow) * 1.4, 0.0, 1.0));
  foam = max(foam, WtChurnFoam(p, flow, churn, t));
  for (int i = 0; i < ${RINGS}; i++) if (uRings[i].z > 0.0 && distance(p, uRings[i].xy) < uRings[i].z + 2.0) foam = max(foam, WtRing(p, uRings[i].xyz, t, uFoam.x));
  foam *= uFoam.y * (1.0 - 0.65 * murk);

  through *= WtTint(shallow, depth);
  vec3 col = WtCompose(through, mirror, body, shallow, veil, fres, uSun, net, glow, spark, foam, uFoamColor * uLight);
  float fog = smoothstep(uFog.x, uFog.y, vAway);
  float edge = WtEdge(p, t, depth, uBody.w);
  float alpha = edge;
  if (uOn.y < 0.5) {
    // Снимка кадра нет: дно видно обычной прозрачностью.
    alpha = edge * (1.0 - (1.0 - veil) * (1.0 - fres) * (1.0 - foam));
    col = WtCompose(body, mirror, body, vec3(1.0), 1.0, fres, uSun, net, glow, spark, foam, uFoamColor * uLight);
  }
  gl_FragColor = vec4(mix(col, uFogColor, fog), alpha);
  #include <colorspace_fragment>
}`;

/** Карты по узлам рельефа: глубина (м) и вид воды. NearestFilter не нужен — обе ложатся на видеокарту с фильтрацией. */
function maps(area, t, level, falls) {
  const n = t.res * t.res;
  const half = new Uint16Array(n);
  for (let i = 0; i < n; i++) half[i] = THREE.DataUtils.toHalfFloat(Number.isNaN(level[i]) ? -4 : Math.max(-20, level[i] - t.heights[i]));
  const depth = new THREE.DataTexture(half, t.res, t.res, THREE.RedFormat, THREE.HalfFloatType);
  const look = new THREE.DataTexture(waterLookMap(area, t, falls), t.res, t.res, THREE.RGBAFormat, THREE.UnsignedByteType);
  for (const x of [depth, look]) {
    x.magFilter = x.minFilter = THREE.LinearFilter;
    x.needsUpdate = true;
  }
  return { depth, look };
}

/**
 * @param o.area, o.t — область и рельеф; o.ax, o.ay, o.az — начало координат сцены в области;
 * o.level — уровень глади по узлам, продлённый на сушу; o.look — data/look.json; o.quality — render.json → water;
 * o.math — текст WaterMath.hlsl; o.falls — где падает вода [[x, z]]; o.stones — твёрдое в воде [{ x, z, r }], координаты области;
 * o.hide() — что не отражать (трава, мелочь): список объектов сцены.
 */
export function createWaterView(o) {
  const { area, t, ax, ay, az, level, look, quality, math, falls, stones, hide } = o;
  const w = look.water;
  const color = (hex) => new THREE.Color(hex);
  const tex = maps(area, t, level, falls);
  const mirrorCfg = quality.reflection ?? { enabled: false };
  const uniforms = {
    uMap: { value: tex.look },
    uDepth: { value: tex.depth },
    uMirrorTex: { value: null },
    uScene: { value: null },
    uMirror: { value: new THREE.Matrix4() },
    uRect: { value: new THREE.Vector4(ax, az, 1 / (t.cell * t.res), 0) },
    uOn: { value: new THREE.Vector4(0, 0, quality.detail ?? 120, 0) },
    uRipple: { value: new THREE.Vector4(w.ripple.size, w.ripple.speed, w.ripple.strength, w.sparkle) },
    uReflect: { value: new THREE.Vector4(w.reflect.strength, w.reflect.base, w.reflect.power, w.reflect.distort) },
    uBody: { value: new THREE.Vector4(w.deepAt, w.opacity[0], w.opacity[1], w.edge) },
    uClear: { value: w.clear },
    uFoam: { value: new THREE.Vector4(w.foam.width, w.foam.strength, w.refract, w.caustics) },
    uFoamColor: { value: color(w.foam.color) },
    uShallow: { value: color(w.shallow) },
    uDeep: { value: color(w.deep) },
    uMurkShallow: { value: color(w.murk.shallow) },
    uMurkDeep: { value: color(w.murk.deep) },
    uHorizon: { value: new THREE.Color() },
    uZenith: { value: color(look.sky.zenith) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSun: { value: new THREE.Color() },
    uLight: { value: new THREE.Color(1, 1, 1) },
    uFogColor: { value: new THREE.Color() },
    uFog: { value: new THREE.Vector2(1e5, 1e6) },
    uRings: { value: Array.from({ length: RINGS }, () => new THREE.Vector4()) },
  };
  const material = new THREE.ShaderMaterial({
    name: 'valley-water',
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: `${hlslToGlsl(math)}\n${FRAGMENT}`,
    transparent: true,
    depthWrite: false,
  });

  // ---------- свет и туман сцены ----------
  const sunColor = new THREE.Color();
  function takeLight(scene, lights) {
    uniforms.uLight.value.setRGB(0, 0, 0);
    for (const l of lights) {
      if (l.isHemisphereLight) uniforms.uLight.value.add(sunColor.copy(l.color).multiplyScalar(l.intensity / Math.PI));
      if (!l.isDirectionalLight) continue;
      const dir = uniforms.uSunDir.value.copy(l.position).sub(l.target.position).normalize();
      sunColor.copy(l.color).multiplyScalar(l.intensity / Math.PI);
      uniforms.uSun.value.copy(sunColor);
      uniforms.uLight.value.add(sunColor.multiplyScalar(Math.max(0, dir.y)));
    }
    if (scene.background?.isColor) uniforms.uHorizon.value.copy(scene.background);
    if (scene.fog) {
      uniforms.uFogColor.value.copy(scene.fog.color);
      uniforms.uFog.value.set(scene.fog.near, scene.fog.far);
    }
  }

  // ---------- отражение ----------
  const eye = new THREE.PerspectiveCamera();
  let target = null;
  const size = new THREE.Vector2();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const up = new THREE.Vector3(0, 1, 0);
  const lookAt = new THREE.Vector3();
  const clear = new THREE.Color();
  // Уровень глади, для которого снимать отражение (выбирает valley.js), или null.
  let mirrorLevel = null;

  /** Камера под водой: перевёрнута через гладь y = level, всё, что ниже глади, срезано. */
  function mirrorCamera(camera, y) {
    lookAt.set(0, 0, -1).applyQuaternion(camera.quaternion);
    eye.position.set(camera.position.x, 2 * y - camera.position.y, camera.position.z);
    eye.up.copy(up).applyQuaternion(camera.quaternion);
    eye.up.y *= -1;
    eye.lookAt(lookAt.x + eye.position.x, -lookAt.y + eye.position.y, lookAt.z + eye.position.z);
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    // Место точки глади на снимке.
    uniforms.uMirror.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    // Ближняя плоскость камеры — сама гладь (косая проекция, E. Lengyel): дно и берег под водой не отражаются.
    plane.set(up, -(y - 0.03)).applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1;
    e[14] = clip.w;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
  }

  /**
   * Далёкие одиночки (маркеры точек, люди и манекены): у косой камеры отражения нет дальней границы, и three.js
   * сам их не отсечёт. Земля, трава и объекты долины сюда не попадают — у них свой отбор.
   */
  const spot = new THREE.Vector3();
  const farAway = [];
  function strangers(scene, valley, cameraPos) {
    farAway.length = 0;
    const check = (x) => {
      if (!x.visible || x.isLight || x === valley || x.name || (!x.isMesh && !x.isGroup)) return;
      const bs = x.isMesh ? x.geometry.boundingSphere : null;
      if (bs) spot.copy(bs.center).applyMatrix4(x.matrixWorld);
      else spot.setFromMatrixPosition(x.matrixWorld);
      if (spot.distanceTo(cameraPos) - (bs?.radius ?? 0) > mirrorCfg.props) farAway.push(x);
    };
    for (const x of scene.children) check(x);
    for (const x of valley.children) check(x);
    return farAway;
  }

  function shootMirror(renderer, scene, camera, mesh) {
    const on = mirrorCfg.enabled && mirrorLevel !== null && camera.position.y > mirrorLevel + 0.05;
    uniforms.uOn.value.x = on ? 1 : 0;
    if (!on) return;
    renderer.getDrawingBufferSize(size).multiplyScalar(mirrorCfg.scale).ceil();
    target ??= new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    uniforms.uMirrorTex.value = target.texture;
    uniforms.uRect.value.w = mirrorLevel;
    mirrorCamera(camera, mirrorLevel);

    // Небо в снимок не рисуем (прозрачность 0): его цвет даёт сам шейдер.
    const was = { target: renderer.getRenderTarget(), background: scene.background, alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate, reset: renderer.info.autoReset };
    renderer.getClearColor(clear);
    const hidden = [mesh, ...hide(), ...strangers(scene, mesh.parent, camera.position)].filter((x) => x?.visible);
    for (const x of hidden) x.visible = false;
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(was.target);
    renderer.info.autoReset = was.reset;
    renderer.shadowMap.autoUpdate = was.shadows;
    renderer.setClearColor(clear, was.alpha);
    scene.background = was.background;
    for (const x of hidden) x.visible = true;
  }

  // ---------- снимок кадра (дно сквозь воду) ----------
  let shot = null;
  const zero = new THREE.Vector2();
  function shootScene(renderer) {
    uniforms.uOn.value.y = 0;
    if (!quality.refraction || renderer.getRenderTarget()) return;
    renderer.getDrawingBufferSize(size);
    if (!shot || shot.image.width !== size.x || shot.image.height !== size.y) {
      shot?.dispose();
      shot = new THREE.FramebufferTexture(size.x, size.y);
      shot.minFilter = shot.magFilter = THREE.LinearFilter;
      uniforms.uScene.value = shot;
    }
    renderer.copyFramebufferToTexture(shot, zero);
    uniforms.uOn.value.y = 1;
  }

  // ---------- кольца пены ----------
  const ringsAt = new THREE.Vector3(NaN, 0, 0);
  function pickStones(cameraPos) {
    if (ringsAt.distanceTo(cameraPos) < 4) return;
    ringsAt.copy(cameraPos);
    const cx = cameraPos.x + ax;
    const cz = cameraPos.z + az;
    const near = stones.map((s) => ({ s, d: (s.x - cx) ** 2 + (s.z - cz) ** 2 })).filter((k) => k.d < 60 * 60).sort((a, b) => a.d - b.d);
    for (let i = 1; i < RINGS; i++) {
      const s = near[i - 1]?.s;
      uniforms.uRings.value[i].set(s?.x ?? 0, s?.z ?? 0, s?.r ?? 0, 0);
    }
  }

  // ---------- дно ----------
  /** Земля под водой и мокрая полоса у берега — песок, галька, водоросли (WtBottom). material — земля (Lambert). */
  function paintGround(material) {
    const b = w.bottom;
    const own = {
      uWaterMap: { value: tex.look },
      uWaterRect: uniforms.uRect,
      uBottom: { value: [b.sand[0], b.sand[1], b.stone[0], b.stone[1], b.weed[0], b.weed[1]].map(color) },
    };
    // У земли уже может быть свой рисунок (ground-material.js): сначала он, дно — поверх.
    const before = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (sh, renderer) => {
      before.call(material, sh, renderer);
      Object.assign(sh.uniforms, own);
      sh.vertexShader = `varying vec3 vGround;\nvarying float vUp;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGround = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vUp = normal.y;');
      sh.fragmentShader = `uniform sampler2D uWaterMap;\nuniform vec4 uWaterRect;\nuniform vec3 uBottom[6];\nvarying vec3 vGround;\nvarying float vUp;\n${hlslToGlsl(math)}\n${sh.fragmentShader}`.replace(
        '#include <alphamap_fragment>', // сразу после цвета
        `{
          vec2 p = vGround.xz + uWaterRect.xy;
          vec4 look = texture2D(uWaterMap, p * uWaterRect.z + 0.5 / vec2(textureSize(uWaterMap, 0)));
          float shore = WtShore(look);
          if (shore > -2.0) {
            float fine = 1.0 - smoothstep(35.0, 80.0, distance(cameraPosition, vGround));
            vec3 bottom = WtBottom(p, shore, WtMurk(look), fine, uBottom[0], uBottom[1], uBottom[2], uBottom[3], uBottom[4], uBottom[5]);
            diffuseColor.rgb = mix(diffuseColor.rgb, bottom, WtBank(p, shore, vUp));
          }
        }
        #include <alphamap_fragment>`,
      );
    };
    material.customProgramCacheKey = () => `${key}+bottom`;
    material.needsUpdate = true;
  }

  // ---------- водопад ----------
  /** Бегущая вода модели (flowMaterial): вторая выборка картинки и белые струи поверх — WtFall. */
  function paintFall(material) {
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (sh, renderer) => {
      before(sh, renderer); // картинка ползёт вниз — models.js
      sh.uniforms.uFallTime = uniforms.uOn;
      sh.uniforms.uFallTint = uniforms.uShallow;
      sh.vertexShader = `varying vec2 vFall;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFall = uv;');
      sh.fragmentShader = `uniform vec4 uFallTime;\nuniform vec3 uFallTint;\nvarying vec2 vFall;\n${hlslToGlsl(math)}\n${sh.fragmentShader}`.replace(
        '#include <map_fragment>',
        `vec4 fallB = texture2D(map, vec2(vFall.x * 0.71 + 0.37, vFall.y * 0.63 - fract(uFallTime.w * 0.83)));
        diffuseColor *= WtFall(texture2D(map, vMapUv), fallB, vFall, uFallTime.w, uFallTint);`,
      );
    };
    material.customProgramCacheKey = () => 'flow-fall';
  }

  // Цвет воды из look.json и он же с тоном этого часа (daycycle.json → water).
  const own = ['uShallow', 'uDeep', 'uMurkShallow', 'uMurkDeep'].map((k) => ({ now: uniforms[k].value, day: uniforms[k].value.clone() }));
  const tone = new THREE.Color();

  const lights = [];
  let known = false;
  return {
    material,
    /** Время суток (valley-daylight.js): какое небо отражается и как гасится синева воды ночью. */
    setDay(d) {
      uniforms.uZenith.value.setRGB(d.zenith[0], d.zenith[1], d.zenith[2], THREE.SRGBColorSpace);
      tone.setRGB(d.water[0], d.water[1], d.water[2], THREE.SRGBColorSpace);
      for (const c of own) c.now.copy(c.day).multiply(tone);
    },
    /** Подключить к мешу глади. Снимки делаются прямо перед её отрисовкой: всё непрозрачное в кадре уже есть. */
    bind(mesh) {
      mesh.onBeforeRender = (renderer, scene, camera) => {
        if (!known) scene.traverse((l) => l.isLight && lights.push(l));
        known = true;
        takeLight(scene, lights);
        shootMirror(renderer, scene, camera, mesh);
        shootScene(renderer);
      };
    },
    paintGround,
    paintFall,
    /** Уровень глади (сцена), которую отражать: ближайшая в кадре; null — отражается одно небо. */
    setLevel(y) {
      mirrorLevel = y;
    },
    /** Каждый кадр: время, герой в воде (wade — глубина под ним, м), ближние камни. */
    update(time, cameraPos, heroPos, wade) {
      uniforms.uOn.value.w = time % 3600;
      uniforms.uRings.value[0].set(heroPos.x + ax, heroPos.z + az, wade > 0.05 && wade < 1.9 ? 0.32 : 0, 0);
      pickStones(cameraPos);
    },
  };
}
