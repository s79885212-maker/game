// Песочница (web/) работает без сборщика: опечатку в импорте или в имени части никто не поймает до запуска в браузере.
// Здесь проверяем связи между файлами: импорты ведут к настоящим именам, а части сцены и долины (scene-*.js, valley-*.js)
// берут из общего объекта (stage, valley) только то, что создано раньше них.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path: string): string => readFileSync(root + path, 'utf8').replace(/\r\n/g, '\n');
const files = readdirSync(`${root}web`).filter((f) => f.endsWith('.js'));
const names = (list: string): string[] => list.replace(/\/\/[^\n]*/g, '').split(',').map((n) => n.trim()).filter(Boolean);

/** Файл проекта за адресом импорта: ./spell/ и ./world/ сервер отдаёт из src/ (tools/web.ts). */
function source(url: string): string {
  const path = url.replace('./', '');
  return /^(spell|world)\//.test(path) ? `src/${path.replace(/\.js$/, '.ts')}` : `web/${path}`;
}

/** Имена, которые отдаёт файл. Экспорт «всего» из соседнего файла — вместе с его именами. */
function exportsOf(path: string): Set<string> {
  const text = read(path);
  const out = new Set<string>();
  for (const m of text.matchAll(/^export (?:async )?(?:function\*?|const|let|class) (\w+)/gm)) out.add(m[1]);
  for (const m of text.matchAll(/^export \{([^}]*)\}/gm)) for (const n of names(m[1])) out.add(n.split(' as ').pop()!.trim());
  for (const m of text.matchAll(/^export \* from '\.\/([^']+)'/gm)) for (const n of exportsOf(path.replace(/[^/]+$/, m[1]))) out.add(n);
  return out;
}

test('импорты в web/ ведут к существующим файлам и именам', () => {
  let checked = 0;
  for (const file of files) {
    for (const m of read(`web/${file}`).matchAll(/^import \{([^}]*)\} from '(\.\/[^']+)';/gm)) {
      const path = source(m[2]);
      assert.ok(existsSync(root + path), `web/${file}: нет файла ${path}`);
      const have = exportsOf(path);
      for (const n of names(m[1])) {
        checked++;
        assert.ok(have.has(n.split(' as ')[0].trim()), `web/${file}: в ${path} нет «${n}»`);
      }
    }
  }
  assert.ok(checked > 100, `импорты не нашлись (${checked})`);
});

/** Части в порядке создания: первая (createStage, createValleyWorld) и список из цикла сборки. */
function partsOf(file: string, first: string): string[] {
  const text = read(`web/${file}`);
  const list = /for \(const create of \[([^\]]*)\]\)/.exec(text);
  assert.ok(list, `web/${file}: не нашёлся список частей`);
  const from = (fn: string): string => {
    const m = new RegExp(`import \\{ ${fn} \\} from '\\./([^']+)'`).exec(text);
    assert.ok(m, `web/${file}: ${fn} не импортирован`);
    return m[1];
  };
  return [first, ...names(list[1])].map(from);
}

for (const [main, first, shared, options] of [
  ['scene.js', 'createStage', 'stage', /createStage\(\{([^}]*)\}\)/],
  ['valley.js', 'createValleyWorld', 'valley', null],
] as const) {
  test(`части ${main} берут из ${shared} только то, что там есть`, () => {
    const given = new Set<string>(options ? names(options.exec(read(`web/${main}`))![1]) : []);
    if (!options) {
      // Данные долины: то, что возвращает loadValleyData, и добавки loadValley.
      const data = read('web/valley-load.js');
      for (const m of data.slice(data.lastIndexOf('  return {')).matchAll(/^ {4}(\w+)[:,]/gm)) given.add(m[1]);
      given.add('react').add('combatSetup');
    }
    const parts = partsOf(main, first);
    const later: [string, string][] = [];
    for (const [i, part] of parts.entries()) {
      const text = read(`web/${part}`);
      const from = i ? shared : 'options';
      for (const m of text.matchAll(new RegExp(`^  const \\{([^}]*)\\} = ${from};`, 'gm'))) {
        for (const n of names(m[1])) assert.ok(given.has(n), `web/${part}: «${n}» нет в ${shared} к моменту создания части`);
      }
      for (const m of text.replace(/\/\/[^\n]*/g, '').matchAll(new RegExp(`(?<![\\w-])${shared}\\.(\\w+)`, 'g'))) later.push([part, m[1]]);
      const back = [...text.matchAll(/^  return \{([^}]*)\};/gm)].pop();
      assert.ok(back, `web/${part}: часть ничего не отдаёт`);
      for (const n of names(back[1])) if (!n.startsWith('...')) given.add(n);
    }
    for (const [part, n] of later) assert.ok(given.has(n), `web/${part}: «${shared}.${n}» никто не создаёт`);
    for (const m of read(`web/${main}`).matchAll(new RegExp(`^  const \\{([^}]*)\\} = ${shared};`, 'gm'))) {
      for (const n of names(m[1])) assert.ok(given.has(n), `web/${main}: «${n}» нет в ${shared}`);
    }
  });
}
