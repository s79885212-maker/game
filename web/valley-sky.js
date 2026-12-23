// Небо долины: купол вокруг камеры — цвет от горизонта к зениту, солнце, луна, звёзды и облака.
// Формулы — те же, что в src/world/sky.ts и в Unity (Shaders/SkyGradient.shader), числа — look.json и daycycle.json.
// Цвета у горизонта переходят в цвет тумана: даль растворяется в небе без шва.

import * as THREE from 'three';

/** Слой купола: камера его видит, а отражение в воде нет (небо в воде считает сама вода, valley-water.js). */
export const SKY_LAYER = 1;

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww; // на самой дальней плоскости: всё остальное рисуется поверх
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uZenith, uHorizon, uFogColor, uSunDir, uSunColor, uMoonDir, uMoonColor, uCloud, uCloudShade;
uniform vec4 uClouds;   // доля, мягкость, крупность, сдвиг ветром
uniform vec4 uDisks;    // 1 − cos радиуса солнца и луны, плотность облаков, звёзды
uniform float uSharpness;
varying vec3 vDir;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v / 0.875;
}
float stars(vec3 d) {
  if (d.y <= 0.02) return 0.0;
  vec2 p = d.xz / (d.y + 0.6) * 26.0, i = floor(p);
  if (hash(i + vec2(3.7, 11.3)) > 0.2) return 0.0;
  vec2 c = 0.25 + 0.5 * vec2(hash(i + vec2(51.1, 7.9)), hash(i + vec2(19.4, 83.2)));
  float size = 0.035 + 0.05 * hash(i + vec2(5.5, 29.8));
  return (1.0 - smoothstep(size * 0.4, size, distance(p - i, c))) * smoothstep(0.02, 0.25, d.y);
}
vec3 body(vec3 col, vec3 d, vec3 at, vec3 c, float edge, float halo, float wide) {
  if (at.y < -0.12) return col;
  float near = clamp(dot(d, at), 0.0, 1.0);
  float rise = smoothstep(-0.12, 0.02, at.y);
  float shine = max(pow(near, 64.0) * halo, pow(near, 8.0) * wide) * rise;
  float face = (1.0 - smoothstep(edge * 0.8, edge * 1.2, 1.0 - near)) * rise * smoothstep(-0.01, 0.01, d.y);
  return mix(mix(col, c, shine), min(vec3(1.0), c * 1.08), face);
}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 1.0 / max(uSharpness, 0.1)));
  if (uDisks.w > 0.0) col += stars(d) * uDisks.w * 0.85;
  col = body(col, d, uSunDir, uSunColor, uDisks.x, 0.6, 0.6 * (1.0 - smoothstep(0.02, 0.45, uSunDir.y)));
  col = body(col, d, uMoonDir, uMoonColor, uDisks.y, 0.35, 0.0);
  if (uClouds.x > 0.001 && d.y > 0.0) {
    float n = fbm(d.xz / (d.y + 0.15) * uClouds.z + uClouds.w * vec2(1.0, 0.35));
    float from = 1.0 - uClouds.x;
    float cloud = smoothstep(from - uClouds.y, from + uClouds.y, n) * uDisks.z * smoothstep(0.02, 0.2, d.y);
    col = mix(col, mix(uCloud, uCloudShade, smoothstep(from, from + 0.3, n)), cloud);
  }
  col = mix(uFogColor, col, smoothstep(0.0, 0.12, d.y));
  // Лёгкое зерно: на тёмном ночном небе иначе видны полосы.
  col += (hash(gl_FragCoord.xy * 0.017) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0); // цвета уже для экрана (sRGB)
}`;

const edge = (degrees) => 1 - Math.cos((degrees * Math.PI) / 180);

/** Купол неба: mesh — в сцену, update(d, fogColor, t) — вид часа из daycycle.ts, цвет тумана [r, g, b] sRGB, секунды. */
export function createSky(look, params) {
  const c = look.clouds;
  const v3 = () => ({ value: new THREE.Vector3() });
  const u = {
    uZenith: v3(), uHorizon: v3(), uFogColor: v3(), uSunDir: v3(), uSunColor: v3(), uMoonDir: v3(), uMoonColor: v3(), uCloud: v3(), uCloudShade: v3(),
    uClouds: { value: new THREE.Vector4(c.cover, c.softness, c.scale, 0) },
    uDisks: { value: new THREE.Vector4(edge(params.sun.disk.size), edge(params.moon.disk.size), c.opacity, 0) },
    uSharpness: { value: look.sky.sharpness },
  };
  const moon = parseInt(params.moon.disk.color.slice(1), 16);
  u.uMoonColor.value.set(((moon >> 16) & 255) / 255, ((moon >> 8) & 255) / 255, (moon & 255) / 255);
  const material = new THREE.ShaderMaterial({ name: 'valley-sky', uniforms: u, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.layers.set(SKY_LAYER);
  // После непрозрачного: небо считается только там, где его видно. До воды и прозрачного — они поверх него.
  mesh.renderOrder = 1000;
  return {
    mesh,
    update(d, fogColor, t) {
      u.uZenith.value.fromArray(d.zenith);
      u.uHorizon.value.fromArray(d.horizon);
      u.uFogColor.value.fromArray(fogColor);
      u.uSunDir.value.fromArray(d.sun);
      u.uSunColor.value.fromArray(d.sunColor);
      u.uMoonDir.value.fromArray(d.moon);
      u.uCloud.value.fromArray(d.clouds.color);
      u.uCloudShade.value.fromArray(d.clouds.shade);
      u.uClouds.value.w = t * c.speed;
      u.uDisks.value.w = d.stars;
    },
  };
}
