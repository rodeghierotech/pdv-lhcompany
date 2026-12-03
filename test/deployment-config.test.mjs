import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const file = (path) => new URL(`../${path}`, import.meta.url);
const config = (path) => JSON.parse(readFileSync(file(path), 'utf8'));

test('a API encaminha as rotas para a função Node e usa agendamento externo', () => {
  const api = config('apps/api/vercel.json');
  assert.equal(api.framework, null);
  assert.equal(api.crons, undefined);
  assert.equal(api.buildCommand, 'pnpm typecheck && pnpm build');
  const candidates = ['app', 'index', 'server'].flatMap((name) =>
    ['', 'src/'].flatMap((prefix) =>
      ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map(
        (extension) => `apps/api/${prefix}${name}.${extension}`,
      ),
    ),
  );
  assert.deepEqual(
    candidates.filter((path) => existsSync(file(path))),
    [],
  );
  assert.equal(existsSync(file('render.yaml')), false);
  assert.deepEqual(api.rewrites, [{ source: '/(.*)', destination: '/api/handler' }]);
  assert.ok(existsSync(file('apps/api/api/handler.js')));
  assert.ok(existsSync(file('apps/api/public/.gitkeep')));
});

test('a PWA suporta links diretos sem reescrever o service worker e os módulos', () => {
  const web = config('apps/web/vercel.json');
  assert.equal(web.outputDirectory, 'dist');
  const fallback = web.rewrites.find((rule) => rule.destination === '/index.html');
  assert.ok(fallback);
  const matches = new RegExp(`^${fallback.source}$`);
  assert.match('/caixa/historico', matches);
  for (const asset of [
    '/sw.js',
    '/assets/PosPage.js',
    '/workbox-example.js',
    '/manifest.webmanifest',
  ]) {
    assert.doesNotMatch(asset, matches);
  }
  assert.ok(web.headers.some((entry) => entry.source === '/sw.js'));
});
