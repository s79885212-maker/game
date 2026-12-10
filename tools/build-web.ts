// Статическая сборка песочницы в dist/ — для выкладки (itch.io, свой сайт, любой хостинг).
//   npm run build:web

import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BROWSER_SOURCES, browserModules, compileModule, DATA_DIR, ROOT, WEB_DIR } from './web.ts';

const DIST = join(ROOT, 'dist');
rmSync(DIST, { recursive: true, force: true });
cpSync(WEB_DIR, DIST, { recursive: true });
// Ядро магии → dist/core, мир → dist/world.
for (const prefix of Object.keys(BROWSER_SOURCES)) {
  mkdirSync(join(DIST, prefix), { recursive: true });
  for (const ts of browserModules(prefix)) {
    const js = ts.replace(/\.ts$/, '.js');
    writeFileSync(join(DIST, prefix, js), compileModule(prefix, js)!);
  }
}
cpSync(DATA_DIR, join(DIST, 'data'), { recursive: true });
console.log(`Готово: ${DIST}`);
