// Земля вблизи в песочнице: рисунок луга и утоптанной земли, рельеф от солнца, дорога с колеями и клочьями травы.
// Те же формулы, что в src/world/ground-shade.ts (там — объяснение каждого шага) и в Unity (Shaders/OpenFWGround.hlsl).
// Числа — data/ground.json. Свет, тени и туман считает обычный MeshLambertMaterial: здесь меняется только цвет до света.
//
// Цвет в three.js линейный: цвета приходят через THREE.Color (он переводит #rrggbb сам), оттенки — отношением цветов.

import * as THREE from 'three';
import { groundTexture, NOISE_SIZE, noiseTexture, STONE } from './world/ground-textures.js';
import { GROUND_LAYERS, MACRO_SCALE, NOISE_TILE, TWIST } from './world/ground-shade.js';

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));

/** Общая часть шейдера земли и дороги. gp — место в координатах области, gn и gs — нормаль и солнце в мире. */
export const GROUND_GLSL = `
uniform sampler2D uMeadow, uEarth, uGroundNoise;
uniform vec2 uGroundTile, uGroundContrast, uGroundMacro; // x — луг, y — земля
uniform vec3 uMeadowDark, uMeadowLight, uEarthDark, uEarthLight, uStone, uReliefShadow;
uniform vec3 uRelief; // наклон, свет, тень
uniform vec2 uUnder; // земля под живой травой: темнее на, до скольких метров

float slopeOf(float v) { return (v * 255.0 - 128.0) / 127.0; }

// Шум пятен: уровень уменьшения — по размеру пикселя на земле (px, м), чтобы читать его и в циклах.
vec4 groundNoise(vec2 p, float tile, float px) {
  return textureLod(uGroundNoise, p / tile, max(0.0, log2(max(px / tile * ${f(NOISE_SIZE)}, 1e-6))));
}

// Рисунок слоя: xy — наклон, z — тон (0 — основной цвет), w — высота.
vec2 twist(vec2 p, vec2 tw) { return vec2(p.x * tw.x - p.y * tw.y, p.x * tw.y + p.y * tw.x); }

vec4 groundDetail(sampler2D tex, vec2 p, vec2 gx, vec2 gy, float tile, float macro, float broad) {
  const vec2 tw = vec2(${f(TWIST.cos)}, ${f(TWIST.sin)});
  float big = tile * ${f(TWIST.scale)};
  vec4 a = textureGrad(tex, p / tile, gx / tile, gy / tile);
  vec4 b = textureGrad(tex, twist(p, tw) / big + ${f(TWIST.shift)}, twist(gx, tw) / big, twist(gy, tw) / big);
  float w = smoothstep(-0.12, 0.12, (b.w - a.w) * 0.6 + (broad - 0.5) * 2.0);
  vec2 sa = vec2(slopeOf(a.x), slopeOf(a.y)), sb = vec2(slopeOf(b.x), slopeOf(b.y));
  sb = vec2(sb.x * tw.x + sb.y * tw.y, -sb.x * tw.y + sb.y * tw.x);
  float wide = tile * ${f(MACRO_SCALE)};
  float coarse = textureGrad(tex, (p + vec2(0.31, 0.67) * tile) / wide, gx / wide, gy / wide).z - 0.502;
  return vec4(mix(sa, sb, w), mix(a.z, b.z, w) - 0.502 + coarse * macro, mix(a.w, b.w, w));
}

vec3 groundTint(vec3 base, float tone, float contrast, vec3 dark, vec3 light) {
  float k = tone * 2.0 * contrast;
  return base * mix(vec3(1.0), dark, clamp(-k, 0.0, 1.0)) * mix(vec3(1.0), light, clamp(k, 0.0, 1.0));
}

vec3 groundRelief(vec3 rgb, vec2 slope, vec3 n, vec3 sun) {
  vec3 v = normalize(n + vec3(slope.x, 0.0, slope.y) * uRelief.x);
  float delta = dot(v, sun) - dot(n, sun);
  return rgb * (1.0 + smoothstep(0.02, 0.24, delta) * uRelief.y) * mix(vec3(1.0), uReliefShadow, smoothstep(0.02, 0.26, -delta) * uRelief.z);
}

float groundStone(float h) { return smoothstep(${f(STONE - 0.03)}, ${f(STONE + 0.03)}, h); }

// Земля и луг: code — 1 луг, 0 утоптанная земля, 0,5 — рисунка нет.
vec3 groundColor(vec3 albedo, float code, vec2 p, vec3 n, vec3 sun, float dist) {
  float wm = clamp(code * 2.0 - 1.0, 0.0, 1.0), we = clamp(1.0 - code * 2.0, 0.0, 1.0);
  if (wm + we <= 0.001) return albedo;
  vec2 gx = dFdx(p), gy = dFdy(p);
  float broad = groundNoise(p, ${f(NOISE_TILE.broad)}, sqrt(length(gx) * length(gy))).x;
  if (wm > 0.0) {
    vec4 d = groundDetail(uMeadow, p, gx, gy, uGroundTile.x, uGroundMacro.x, broad);
    float under = uUnder.x * (1.0 - smoothstep(uUnder.y * 0.6, uUnder.y, dist)) * (1.0 - d.w * 0.6);
    return groundRelief(groundTint(albedo, (d.z - under) * wm, uGroundContrast.x, uMeadowDark, uMeadowLight), d.xy * wm, n, sun);
  }
  vec4 d = groundDetail(uEarth, p, gx, gy, uGroundTile.y, uGroundMacro.y, broad);
  vec3 rgb = groundTint(albedo, d.z * we, uGroundContrast.y, uEarthDark, uEarthLight);
  return groundRelief(mix(rgb, uStone * (1.0 + d.z), groundStone(d.w) * we), d.xy * we, n, sun);
}
`;

/** Дорога: road — e, q, вбок по x и z (paths.ts → PathRibbon.road). */
export const ROAD_GLSL = `
uniform vec4 uRoadGrass;  // сдвиг, клочья, бахрома, травинки, м
uniform vec4 uRoadShape;  // мягкость края, половина ширины колеи, глубина колеи, темнота колеи
uniform vec4 uRoadBorder; // тень у травы: ширина, сила; сухая кромка: ширина, сила
uniform vec2 uRoadMiddle; // от колеи, м; сколько травы
uniform vec4 uRoadBank;   // насколько ниже дёрна, ширина обрыва, высота травы для тени, докуда видно, м
uniform vec3 uRoadCenter, uRoadWorn, uRoadRut, uRoadEdge;

// Профиль колеи 0..1: плавный жёлоб, снаружи — выдавленный валик (минус).
float rutProfile(float q, float halfW) {
  float a = abs(q) / halfW;
  return 1.0 - smoothstep(0.25, 1.0, a) - 0.3 * smoothstep(0.9, 1.35, a) * (1.0 - smoothstep(1.45, 2.3, a));
}

// Дно дороги в точке p + d: x — глубина под дёрном, м (минус — трава над ним), y — маска травы, м (плюс — трава),
// z — насколько утоплено 0..1, w — колея. road — e, q и вбок по x и z; near — вблизи 1, вдали дорога плоская.
vec4 roadFloor(vec4 road, vec2 p, vec2 d, float px, float near) {
  bool ruts = road.y < 5.0;
  float side = dot(d, road.zw);
  float e = road.x + side, q = road.y + (ruts ? side : 0.0);
  vec4 broad = groundNoise(p + d, ${f(NOISE_TILE.broad)}, px), clump = groundNoise(p + d, ${f(NOISE_TILE.clump)}, px), fray = groundNoise(p + d, ${f(NOISE_TILE.fray)}, px);
  float wobble = (fray.y - 0.5) * uRoadGrass.z;
  float edge = e + uRoadGrass.x + (clump.x - 0.5) * uRoadGrass.y + wobble;
  float middle = -q - uRoadMiddle.x + min(0.0, (broad.z - 1.0 + uRoadMiddle.y) * 1.6) + wobble * 0.7;
  float g = max(edge, ruts ? middle : -9.0);
  float sunk = smoothstep(0.0, uRoadBank.y, -g);
  float wear = ruts ? mix(0.6, 1.0, smoothstep(0.35, 0.6, broad.y)) : 0.0;
  float inRut = ruts ? rutProfile(q + (clump.y - 0.5) * 0.14 + (fray.z - 0.5) * 0.1, uRoadShape.y) * wear : 0.0;
  float depth = sunk * (uRoadBank.x + uRoadShape.z * inRut + (fray.x - 0.5) * 0.03) - smoothstep(0.0, 0.3, g) * uRoadBank.z;
  return vec4(depth * near, g, sunk, inRut);
}

// Дорога вблизи: цвет и непрозрачность. Лента лежит на уровне дёрна, луч взгляда (view — от глаза к точке)
// идёт сквозь неё до дна; к солнцу — второй луч, за тенью от дёрна, травы и края колеи.
vec4 roadColor(vec4 road, vec2 p, vec3 n, vec3 sun, vec3 view, float dist) {
  vec2 gx = dFdx(p), gy = dFdy(p);
  float px = sqrt(length(gx) * length(gy));
  float near = 1.0 - smoothstep(uRoadBank.w * 0.6, uRoadBank.w, dist);
  vec4 top = roadFloor(road, p, vec2(0.0, 0.0), px, near);
  float blade = textureGrad(uMeadow, p / uGroundTile.x, gx / uGroundTile.x, gy / uGroundTile.x).w;
  float soft = max(uRoadShape.x, px);
  float alpha = 1.0 - smoothstep(-soft, soft, top.y + (blade - 0.5) * uRoadGrass.w);

  vec2 d = vec2(0.0, 0.0);
  vec4 hit = top;
  if (near > 0.0) {
    vec2 slide = view.xz / max(0.16, -view.y);
    float deepest = (uRoadBank.x + uRoadShape.z + 0.015) * near;
    float lo = 0.0, hi = 0.0;
    bool found = false;
    for (int k = 1; k <= 6; k++) {
      if (!found) {
        float t = deepest * float(k) / 6.0;
        if (max(0.0, roadFloor(road, p, slide * t, px, near).x) <= t) { found = true; hi = t; } else lo = t;
      }
    }
    // Дно между двумя шагами — уточняем делением пополам, иначе стенка обрыва идёт ступеньками.
    for (int j = 0; j < 4; j++) {
      float m = (lo + hi) * 0.5;
      if (max(0.0, roadFloor(road, p, slide * m, px, near).x) > m) lo = m; else hi = m;
    }
    d = found ? slide * hi : vec2(0.0, 0.0);
    hit = roadFloor(road, p, d, px, near);
  }
  vec2 h = p + d;
  vec4 broad = groundNoise(h, ${f(NOISE_TILE.broad)}, px), clump = groundNoise(h, ${f(NOISE_TILE.clump)}, px);
  vec4 det = groundDetail(uEarth, h, gx, gy, uGroundTile.y, uGroundMacro.y, broad.x);

  vec3 rgb = mix(uRoadCenter, uRoadWorn, smoothstep(0.4, 0.7, clump.z) * 0.6);
  rgb = mix(rgb, uRoadRut, clamp(hit.w, 0.0, 1.0) * uRoadShape.w);
  rgb = mix(rgb, uRoadEdge, smoothstep(-uRoadBorder.z, 0.0, hit.y) * uRoadBorder.w);
  rgb = groundTint(rgb, det.z, uGroundContrast.y, uEarthDark, uEarthLight);
  rgb = mix(rgb, uStone * (1.0 + det.z), groundStone(det.w) * 0.85);
  // Стенка обрыва под дёрном — сырая тёмная земля.
  rgb = mix(rgb, uRoadRut * (0.95 + det.z), smoothstep(0.1, 0.7, (1.0 - hit.z) * near) * 0.8);

  float low = max(0.0, hit.x), shade = 0.0;
  vec2 slope = det.xy;
  if (near > 0.0) {
    float s = 0.035;
    slope.x += clamp((max(0.0, roadFloor(road, p, d + vec2(s, 0.0), px, near).x) - low) / s, -0.9, 0.9);
    slope.y += clamp((max(0.0, roadFloor(road, p, d + vec2(0.0, s), px, near).x) - low) / s, -0.9, 0.9);
    float rise = low + uRoadBank.z * near;
    vec2 run = sun.xz * rise / max(0.2, sun.y);
    for (int i = 0; i < 4; i++) {
      float t = (float(i) + 0.5) / 4.0;
      shade = max(shade, smoothstep(0.004, 0.035, low - rise * t - roadFloor(road, p, d + run * t, px, near).x));
    }
  }
  rgb = groundRelief(rgb, slope, n, sun);
  float under = max(shade, (1.0 - smoothstep(0.0, uRoadBorder.x, -hit.y)) * 0.6) * uRoadBorder.y;
  return vec4(rgb * mix(vec3(1.0, 1.0, 1.0), uReliefShadow * 0.8, under), alpha);
}
`;

function dataTexture(t) {
  const tex = new THREE.DataTexture(t.data, t.size, t.size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8; // земля видна под острым углом: без этого рисунок вдали мылится (three.js сам урежет до возможного)
  tex.needsUpdate = true;
  return tex;
}

/**
 * Материалы земли и дороги. params — data/ground.json, paths — data/paths.json (цвета дороги и ширина колеи),
 * ax, az — начало координат сцены в области: рисунок привязан к карте, а не к сцене. noise — шум для маски травы.
 */
export function createGroundLook(params, paths, ax, az) {
  const { layers, sizeWeb, seed } = params.textures;
  const noise = noiseTexture(seed);
  const color = (hex) => new THREE.Color(hex);
  const ratio = (layer, key) => {
    const t = params.tones[layer], c = color(t[key]), b = color(t.base);
    return new THREE.Vector3(c.r / b.r, c.g / b.g, c.b / b.b);
  };
  const pair = (get) => new THREE.Vector2(...GROUND_LAYERS.map(get));
  const { grass, middle, edgeShade, dry, rut, bank } = params.road;
  const value = (v) => ({ value: v });
  const shared = {
    uGroundOrigin: value(new THREE.Vector2(ax, az)),
    uMeadow: value(dataTexture(groundTexture('meadow', sizeWeb, layers.meadow))),
    uEarth: value(dataTexture(groundTexture('earth', sizeWeb, layers.earth))),
    uGroundNoise: value(dataTexture(noise)),
    uGroundTile: value(pair((l) => layers[l].tile)),
    uGroundContrast: value(pair((l) => params.tones[l].contrast)),
    uGroundMacro: value(pair((l) => params.tones[l].macro)),
    uMeadowDark: value(ratio('meadow', 'dark')),
    uMeadowLight: value(ratio('meadow', 'light')),
    uEarthDark: value(ratio('earth', 'dark')),
    uEarthLight: value(ratio('earth', 'light')),
    uStone: value(color(params.road.stone)),
    uReliefShadow: value(color(params.relief.shadow)),
    uUnder: value(new THREE.Vector2(params.under.strength, params.under.far)),
    uRelief: value(new THREE.Vector3(params.relief.strength, params.relief.lit, params.relief.shade)),
  };
  const roadOnly = {
    uRoadGrass: value(new THREE.Vector4(grass.shift, grass.clump, grass.fray, grass.blades)),
    uRoadShape: value(new THREE.Vector4(grass.soft, (paths?.ruts.width ?? 0.45) / 2, rut.depth, rut.dark)),
    uRoadBorder: value(new THREE.Vector4(edgeShade.width, edgeShade.strength, dry.width, dry.strength)),
    uRoadBank: value(new THREE.Vector4(bank.depth, bank.width, bank.turf, bank.far)),
    uRoadMiddle: value(new THREE.Vector2(middle.from, middle.amount)),
    ...(paths ? {
      uRoadCenter: value(color(paths.colors.center)),
      uRoadWorn: value(color(paths.colors.worn)),
      uRoadRut: value(color(paths.colors.rut)),
      uRoadEdge: value(color(paths.colors.edge)),
    } : {}),
  };

  /** Дописывает в материал рисунок земли: paint — строка GLSL, меняющая diffuseColor (gp, gn, gs уже посчитаны). */
  function paint(mat, key, uniforms, extra, attr, line) {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = `${attr}uniform vec2 uGroundOrigin;\nvarying vec2 vGroundAt;\nvarying vec3 vGroundN;\nvarying vec3 vGroundW;\n` + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGroundW = (modelMatrix * vec4(position, 1.0)).xyz;
        vGroundAt = vGroundW.xz + uGroundOrigin;
        vGroundN = normal; // меши земли и дороги не повёрнуты
        ${attr ? 'vRoad = road;' : ''}`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', `varying vec2 vGroundAt;\nvarying vec3 vGroundN;\nvarying vec3 vGroundW;\n${attr ? 'varying vec4 vRoad;\n' : ''}${GROUND_GLSL}${extra}\nvoid main() {`)
        .replace(
          '#include <color_fragment>',
          `vec3 gn = normalize(vGroundN);
          float gd = distance(vGroundW, cameraPosition);
          #if NUM_DIR_LIGHTS > 0
            vec3 gs = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
          #else
            vec3 gs = vec3(0.0, 1.0, 0.0);
          #endif
          ${line}`,
        );
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  }

  return {
    noise,
    /** Земля: цвет вершин — rgb и код слоя (layerCode) в четвёртом числе. */
    ground: paint(new THREE.MeshLambertMaterial({ vertexColors: true }), 'ground', shared, '', '', '#ifdef USE_COLOR_ALPHA\n  diffuseColor.rgb = groundColor(vColor.rgb, vColor.a, vGroundAt, gn, gs, gd);\n#endif'),
    /** Дорога: лента с атрибутом road, край и середина — по маске травы. */
    road: paint(
      new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
      'road',
      { ...shared, ...roadOnly },
      ROAD_GLSL,
      'attribute vec4 road;\nvarying vec4 vRoad;\n',
      'diffuseColor = roadColor(vRoad, vGroundAt, gn, gs, (vGroundW - cameraPosition) / gd, gd);\nif (diffuseColor.a < 0.004) discard;',
    ),
  };
}
