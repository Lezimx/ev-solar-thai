#!/usr/bin/env node
/**
 * serve.mjs — a tiny static file server for local preview.
 * Zero dependencies. Serves `dist/` on http://localhost:4173
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

const ROOT = resolve(process.cwd(), 'dist');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || 'localhost';

/** "" for a root domain, "/ev-solar-thai" for GitHub Pages — matches build.mjs. */
function normalizeBasePath(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '/') return '';
  return `/${raw.replace(/^\/+/, '').replace(/\/+$/, '')}`;
}

function readBasePath() {
  if (process.env.BASE_PATH !== undefined) return normalizeBasePath(process.env.BASE_PATH);
  try {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), 'data', 'monetization.json'), 'utf8'));
    return normalizeBasePath(config.basePath ?? '');
  } catch {
    return '';
  }
}

const BASE_PATH = readBasePath();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

if (!existsSync(ROOT)) {
  console.error('\n[dev] ไม่พบโฟลเดอร์ dist/ — รัน `npm run build` ก่อน\n');
  process.exit(1);
}

/** Decoded pathname for a request, or null when it cannot be parsed. */
function pathnameOf(urlPath) {
  try {
    return decodeURIComponent(new URL(urlPath, 'http://localhost').pathname);
  } catch {
    return null;
  }
}

/** Strip the deployment base path so /ev-solar-thai/compare/ maps to dist/compare/. */
function stripBase(pathname) {
  if (!BASE_PATH) return pathname;
  if (pathname === BASE_PATH) return '/';
  if (pathname.startsWith(`${BASE_PATH}/`)) return pathname.slice(BASE_PATH.length) || '/';
  return null;
}

/** Resolve a request path to a file inside ROOT, or null when outside / missing. */
function resolveFile(urlPath) {
  const pathname = pathnameOf(urlPath);
  if (pathname === null) return null;
  const local = stripBase(pathname);
  if (local === null) return null;

  const target = normalize(join(ROOT, local));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) return null;

  if (existsSync(target) && statSync(target).isDirectory()) {
    const index = join(target, 'index.html');
    return existsSync(index) ? index : null;
  }
  if (existsSync(target) && statSync(target).isFile()) return target;

  const html = `${target}.html`;
  if (existsSync(html)) return html;

  const index = join(target, 'index.html');
  if (existsSync(index)) return index;

  return null;
}

const server = createServer((req, res) => {
  const pathname = pathnameOf(req.url || '/');
  if (pathname === null) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('bad request');
    return;
  }
  if (stripBase(pathname) === null) {
    res.writeHead(302, { location: `${BASE_PATH}${pathname === '/' ? '/' : pathname}` });
    res.end();
    return;
  }

  const file = resolveFile(req.url || '/');
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>404</title><p style="font-family:sans-serif;padding:2rem">ไม่พบหน้านี้ — <a href="${BASE_PATH}/">กลับหน้าแรก</a></p>`);
    return;
  }
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-cache',
  });
  createReadStream(file).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(
    `\n  EVSolarThai dev server\n  http://${HOST}:${PORT}${BASE_PATH}/\n  serving ${ROOT}\n  base path: ${BASE_PATH || '(root)'}\n  (Ctrl+C to stop)\n`,
  );
});
