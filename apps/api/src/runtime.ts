import type Fastify from 'fastify';
import { buildApp } from './application.js';
import { loadEnv } from './config/env.js';
import { createPool } from './db/pool.js';

export async function createRuntime(createFastify?: typeof Fastify) {
  const env = loadEnv();
  const pool = createPool(
    env.DATABASE_URL,
    (err) => console.error('erro no pool de conexões:', err.message),
    { max: env.DATABASE_POOL_MAX },
  );
  const app = await buildApp({ env, pool }, createFastify);
  return { app, env, pool };
}
