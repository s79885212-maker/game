// Статическая сборка песочницы в dist/ — для выкладки (itch.io, свой сайт, любой хостинг).
//   npm run build:web

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ART_DIR, BROWSER_SOURCES, browserModules, compileModule, DATA_DIR, ROOT, SHADER_DIR, SHARED_SHADERS, WEB_DIR } from './web.ts';

const DIST = join(ROOT, 'dist');
rmSync(DIST, { recursive: true, force: true });
cpSync(WEB_DIR, DIST, { recursive: true });
// Магия → dist/spell, мир → dist/world.
for (const prefix of Object.keys(BROWSER_SOURCES)) {
  mkdirSync(join(DIST, prefix), { recursive: true });
  for (const ts of browserModules(prefix)) {
    const js = ts.replace(/\.ts$/, '.js');
    writeFileSync(join(DIST, prefix, js), compileModule(prefix, js)!);
  }
}
cpSync(DATA_DIR, join(DIST, 'data'), { recursive: true });
// Формулы воды — общие с Unity (web/valley-water.js).
for (const f of SHARED_SHADERS) cpSync(join(SHADER_DIR, f), join(DIST, 'shaders', f));
// Модели для webModel и webLods (data/props.json): .glb и их текстуры .png (атлас набора зданий) — .obj/.fbx нужны одному Unity.
const models = join(ART_DIR, 'models');
if (existsSync(models)) {
  cpSync(models, join(DIST, 'art', 'models'), { recursive: true, filter: (src) => !/\.[^/\\]+$/.test(src) || src.endsWith('.glb') || src.endsWith('.png') });
}
console.log(`Готово: ${DIST}`);
