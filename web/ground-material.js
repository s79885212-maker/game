// Земля вблизи в песочнице: рисунок луга и утоптанной земли, рельеф от солнца, дорога с колеями и клочьями травы.
// Те же формулы, что в src/world/ground-shade.ts (там — объяснение каждого шага) и в Unity (Shaders/OpenFWGround.hlsl).
// Числа — data/ground.json. Свет, тени и туман считает обычный MeshLambertMaterial: здесь меняется только цвет до света.
//
// Цвет в three.js линейный: цвета приходят через THREE.Color (он переводит #rrggbb сам), оттенки — отношением цветов.

import * as THREE from 'three';
import { groundTexture, noiseTexture, STONE } from './world/ground-textures.js';
import { GROUND_LAYERS, MACRO_SCALE, NOISE_TILE, TWIST } from './world/ground-shade.js';

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));

/** Общая часть шейдера земли и дороги. gp — место в координатах области, gn и gs — нормаль и солнце в мире. */
export const GROUND_GLSL = `
uniform sampler2D uMeadow, uEarth, uGroundNoise;
uniform vec2 uGroundTile, uGroundContrast, uGroundMacro; // x — луг, y — земля
uniform vec3 uMeadowDark, uMeadowLight, uEarthDark, uEarthLight, uStone, uReliefShadow;
uniform vec3 uRelief; // наклон, свет, тень

float slopeOf(float v) { return (v * 255.0 - 128.0) / 127.0; }

// Рисунок слоя: xy — наклон, z — тон (0 — основной цвет), w — высота.
vec4 groundDetail(sampler2D tex, vec2 p, float tile, float macro, float broad) {
  const vec2 tw = vec2(${f(TWIST.cos)}, ${f(TWIST.sin)});
  float big = tile * ${f(TWIST.scale)};
  vec4 a = texture2D(tex, p / tile);
  vec4 b = texture2D(tex, vec2(p.x * tw.x - p.y * tw.y, p.x * tw.y + p.y * tw.x) / big + ${f(TWIST.shift)});
  float w = smoothstep(-0.12, 0.12, (b.w - a.w) * 0.6 + (broad - 0.5) * 2.0);
  vec2 sa = vec2(slopeOf(a.x), slopeOf(a.y)), sb = vec2(slopeOf(b.x), slopeOf(b.y));
  sb = vec2(sb.x * tw.x + sb.y * tw.y, -sb.x * tw.y + sb.y * tw.x);
  float coarse = texture2D(tex, (p + vec2(0.31, 0.67) * tile) / (tile * ${f(MACRO_SCALE)})).z - 0.502;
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
vec3 groundColor(vec3 albedo, float code, vec2 p, vec3 n, vec3 sun) {
  float wm = clamp(code * 2.0 - 1.0, 0.0, 1.0), we = clamp(1.0 - code * 2.0, 0.0, 1.0);
  if (wm + we <= 0.001) return albedo;
  float broad = texture2D(uGroundNoise, p / ${f(NOISE_TILE.broad)}).x;
  if (wm > 0.0) {
    vec4 d = groundDetail(uMeadow, p, uGroundTile.x, uGroundMacro.x, broad);
    return groundRelief(groundTint(albedo, d.z * wm, uGroundContrast.x, uMeadowDark, uMeadowLight), d.xy * wm, n, sun);
  }
  vec4 d = groundDetail(uEarth, p, uGroundTile.y, uGroundMacro.y, broad);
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
uniform vec3 uRoadCenter, uRoadWorn, uRoadRut, uRoadEdge;

float rutSlope(float q, float halfW, float depth) {
  float a = abs(q);
  if (a < halfW) return sign(q) * depth * PI / halfW * 0.5 * sin(PI * a / halfW);
  if (a < halfW * 2.2) return sign(q) * depth * 0.21 * PI * sin(2.0 * PI * (a - halfW) / (halfW * 1.2));
  return 0.0;
}

vec4 roadColor(vec4 road, vec2 p, vec3 n, vec3 sun) {
  float px = sqrt(length(dFdx(p)) * length(dFdy(p)));
  vec4 broad = texture2D(uGroundNoise, p / ${f(NOISE_TILE.broad)});
  vec4 clump = texture2D(uGroundNoise, p / ${f(NOISE_TILE.clump)});
  vec4 fray = texture2D(uGroundNoise, p / ${f(NOISE_TILE.fray)});
  float blade = texture2D(uMeadow, p / uGroundTile.x).w;
  bool ruts = road.y < 5.0;
  // Маска травы, м: больше нуля — трава (клочья у края и полоса между колеями).
  float wobble = (fray.y - 0.5) * uRoadGrass.z + (blade - 0.5) * uRoadGrass.w;
  float side = road.x + uRoadGrass.x + (clump.x - 0.5) * uRoadGrass.y + wobble;
  float middle = -road.y - uRoadMiddle.x + min(0.0, (broad.z - 1.0 + uRoadMiddle.y) * 1.6) + wobble * 0.7;
  float g = max(side, ruts ? middle : -9.0);
  float soft = max(uRoadShape.x, px);
  float alpha = 1.0 - smoothstep(-soft, soft, g);

  vec4 d = groundDetail(uEarth, p, uGroundTile.y, uGroundMacro.y, broad.x);
  float wear = ruts ? mix(0.5, 1.0, smoothstep(0.3, 0.65, broad.y)) : 0.0;
  float q = road.y + (clump.y - 0.5) * 0.16 + (fray.z - 0.5) * 0.14;
  float inRut = (1.0 - smoothstep(uRoadShape.y * 0.55, uRoadShape.y * 1.05, abs(q))) * wear;
  vec3 rgb = mix(uRoadCenter, uRoadWorn, smoothstep(0.4, 0.7, clump.z) * 0.6);
  rgb = mix(rgb, uRoadRut, inRut * uRoadShape.w);
  rgb = mix(rgb, uRoadEdge, smoothstep(-uRoadBorder.z, 0.0, g) * uRoadBorder.w);
  rgb = groundTint(rgb, d.z, uGroundContrast.y, uEarthDark, uEarthLight);
  rgb = mix(rgb, uStone * (1.0 + d.z), groundStone(d.w) * 0.85);
  float slope = ruts ? -rutSlope(q, uRoadShape.y, uRoadShape.z) * wear : 0.0;
  rgb = groundRelief(rgb, d.xy + slope * road.zw, n, sun);
  float under = (1.0 - smoothstep(0.0, uRoadBorder.x, -g)) * uRoadBorder.y;
  return vec4(rgb * mix(vec3(1.0), uReliefShadow, under), alpha);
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
  const { grass, middle, edgeShade, dry, rut } = params.road;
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
    uRelief: value(new THREE.Vector3(params.relief.strength, params.relief.lit, params.relief.shade)),
  };
  const roadOnly = {
    uRoadGrass: value(new THREE.Vector4(grass.shift, grass.clump, grass.fray, grass.blades)),
    uRoadShape: value(new THREE.Vector4(grass.soft, (paths?.ruts.width ?? 0.45) / 2, rut.depth, rut.dark)),
    uRoadBorder: value(new THREE.Vector4(edgeShade.width, edgeShade.strength, dry.width, dry.strength)),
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
      sh.vertexShader = `${attr}uniform vec2 uGroundOrigin;\nvarying vec2 vGroundAt;\nvarying vec3 vGroundN;\n` + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGroundAt = (modelMatrix * vec4(position, 1.0)).xz + uGroundOrigin;
        vGroundN = normal; // меши земли и дороги не повёрнуты
        ${attr ? 'vRoad = road;' : ''}`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', `varying vec2 vGroundAt;\nvarying vec3 vGroundN;\n${attr ? 'varying vec4 vRoad;\n' : ''}${GROUND_GLSL}${extra}\nvoid main() {`)
        .replace(
          '#include <color_fragment>',
          `vec3 gn = normalize(vGroundN);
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
    ground: paint(new THREE.MeshLambertMaterial({ vertexColors: true }), 'ground', shared, '', '', '#ifdef USE_COLOR_ALPHA\n  diffuseColor.rgb = groundColor(vColor.rgb, vColor.a, vGroundAt, gn, gs);\n#endif'),
    /** Дорога: лента с атрибутом road, край и середина — по маске травы. */
    road: paint(
      new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
      'road',
      { ...shared, ...roadOnly },
      ROAD_GLSL,
      'attribute vec4 road;\nvarying vec4 vRoad;\n',
      'diffuseColor = roadColor(vRoad, vGroundAt, gn, gs);\nif (diffuseColor.a < 0.004) discard;',
    ),
  };
}
