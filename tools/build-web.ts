// Статическая сборка песочницы в dist/ — для выкладки (itch.io, свой сайт, любой хостинг).
//   npm run build:web

import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileCore, coreModules, DATA_DIR, ROOT, WEB_DIR } from './web.ts';

const DIST = join(ROOT, 'dist');
rmSync(DIST, { recursive: true, force: true });
cpSync(WEB_DIR, DIST, { recursive: true });
mkdirSync(join(DIST, 'core'), { recursive: true });
for (const ts of coreModules()) {
  const js = ts.replace(/\.ts$/, '.js');
  writeFileSync(join(DIST, 'core', js), compileCore(js)!);
}
cpSync(DATA_DIR, join(DIST, 'data'), { recursive: true });
console.log(`Готово: ${DIST}`);
