import Fastify from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { createPool } from '../src/db/pool.js';
import { registerNuvemshopCron } from '../src/modules/nuvemshop/cron.js';

const config = { DATABASE_URL: 'postgres://localhost/pdv', JWT_SECRET: 'a'.repeat(32) };
const secret = 'b'.repeat(32);
const run = vi.fn();

afterEach(() => {
  run.mockReset();
});

it('usa uma conexão por instância Vercel e mantém o padrão local', async () => {
  expect(loadEnv(config).DATABASE_POOL_MAX).toBe(10);
  const env = loadEnv({ ...config, VERCEL: '1' });
  const pool = createPool(env.DATABASE_URL, undefined, { max: env.DATABASE_POOL_MAX });
  try {
    expect(pool.options.max).toBe(1);
  } finally {
    await pool.end();
  }
  expect(loadEnv({ ...config, DATABASE_POOL_MAX: '3' }).DATABASE_POOL_MAX).toBe(3);
  expect(() => loadEnv({ ...config, DATABASE_POOL_MAX: '0' })).toThrow('DATABASE_POOL_MAX');
});

it('omite o cron quando o segredo está ausente', async () => {
  const app = Fastify();
  registerNuvemshopCron(app, undefined, run);
  try {
    const r = await app.inject({ method: 'POST', url: '/internal/cron/nuvemshop' });
    expect(r.statusCode).toBe(404);
    expect(run).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});

it('exige o Bearer correto e executa um ciclo por chamada autorizada', async () => {
  const instance = Fastify();
  registerNuvemshopCron(instance, secret, run);
  const post = (authorization?: string) =>
    instance.inject({
      method: 'POST',
      url: '/internal/cron/nuvemshop',
      headers: authorization ? { authorization } : {},
    });
  try {
    for (const authorization of [undefined, secret, 'Bearer incorreto']) {
      expect((await post(authorization)).statusCode).toBe(401);
    }
    expect(run).not.toHaveBeenCalled();
    run.mockResolvedValueOnce({ events: {}, outbox: {} });
    expect((await post(`Bearer ${secret}`)).statusCode).toBe(200);
    expect(run).toHaveBeenCalledTimes(1);
    run.mockRejectedValueOnce(new Error('detalhes privados'));
    const failure = await post(`Bearer ${secret}`);
    expect(failure.statusCode).toBe(503);
    expect(failure.body).not.toContain('detalhes privados');
  } finally {
    await instance.close();
  }
});
