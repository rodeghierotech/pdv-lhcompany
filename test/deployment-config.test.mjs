import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const file = (path) => new URL(`../${path}`, import.meta.url);
const config = (path) => JSON.parse(readFileSync(file(path), 'utf8'));

test('a API usa apenas a entrada Fastify reconhecida pela Vercel e o agendamento externo', () => {
  const api = config('apps/api/vercel.json');
  assert.equal(api.crons, undefined);
  assert.equal(api.buildCommand, undefined);
  const candidates = ['app', 'index', 'server'].flatMap((name) =>
    ['', 'src/'].map((prefix) => `apps/api/${prefix}${name}.ts`),
  );
  assert.deepEqual(
    candidates.filter((path) => existsSync(file(path))),
    ['apps/api/src/server.ts'],
  );
  assert.equal(existsSync(file('render.yaml')), false);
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
