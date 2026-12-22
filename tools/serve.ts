// Локальный сервер песочницы: npm run sandbox → http://localhost:5173
// Ядро и data/*.json читаются на каждый запрос: поправили таблицу — обновили страницу.

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { ART_DIR, BROWSER_SOURCES, compileModule, DATA_DIR, MIME, SHADER_DIR, WEB_DIR } from './web.ts';

const PORT = Number(process.env.PORT ?? 5173);

function safeJoin(base: string, rel: string): string | null {
  const p = normalize(join(base, rel));
  return p.startsWith(base) ? p : null;
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let path = decodeURIComponent(url.pathname);
  const send = (status: number, body: string | Buffer, type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(body);
  };

  try {
    // /spell/*.js — магия, /world/*.js — мир (рельеф); TypeScript отдаётся без типов.
    const prefix = path.split('/')[1];
    if (prefix in BROWSER_SOURCES) {
      const js = compileModule(prefix, path.slice(prefix.length + 2));
      return js === null ? send(404, 'Нет такого модуля') : send(200, js, MIME['.js']);
    }
    const [base, rel] = path.startsWith('/data/')
      ? [DATA_DIR, path.slice(6)]
      : path.startsWith('/art/')
        ? [ART_DIR, path.slice(5)]
        : path.startsWith('/shaders/')
          ? [SHADER_DIR, path.slice(9)]
          : [WEB_DIR, path === '/' ? 'index.html' : path];
    const file = safeJoin(base, rel);
    if (!file || !existsSync(file) || !statSync(file).isFile()) return send(404, 'Не найдено');
    send(200, readFileSync(file), MIME[extname(file)] ?? 'application/octet-stream');
  } catch (err) {
    send(500, (err as Error).stack ?? String(err));
  }
});

server.listen(PORT, () => {
  console.log(`Песочница рун: http://localhost:${PORT}`);
});
