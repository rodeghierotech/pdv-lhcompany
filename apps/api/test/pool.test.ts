import { X509Certificate } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  createPool,
  databaseTimeoutStage,
  measureDatabaseRead,
  withTransaction,
} from '../src/db/pool.js';
import type { DatabaseTiming } from '../src/db/pool.js';
import { buildApp } from '../src/application.js';
import { loadEnv } from '../src/config/env.js';

it('limita espera pelo pool e descarta a conexão após timeout de uma transação', async () => {
  const pool = createPool(process.env.DATABASE_URL!, undefined, {
    max: 1,
    connectionTimeoutMs: 500,
    queryTimeoutMs: 500,
  });
  const app = await buildApp({ env: loadEnv(), pool });
  app.get('/test/slow-query', async () => pool.query('select pg_sleep(3)'));
  try {
    const held = await pool.connect();
    try {
      const failure = await pool.query('select 1').catch((err: unknown) => err);
      expect(databaseTimeoutStage(failure)).toBe('connection');
    } finally {
      held.release();
    }
    const failure = await withTransaction(pool, async (tx) => {
      await tx.query('create temporary table timeout_test (id integer)');
      await tx.query('select pg_sleep(3)');
    }).catch((err: unknown) => err);
    expect(databaseTimeoutStage(failure)).toBe('query');
    expect(pool.totalCount).toBe(0);
    const response = await app.inject('/test/slow-query');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: 'DATABASE_TIMEOUT' } });
    await expect(pool.query('select 1')).resolves.toMatchObject({ rowCount: 1 });
  } finally {
    await app.close();
    await pool.end();
  }
});

it('distingue a espera por conexão do tempo da consulta e libera a conexão', async () => {
  const pool = createPool(process.env.DATABASE_URL!, undefined, { max: 1 });
  const timings: DatabaseTiming[] = [];
  try {
    const held = await pool.connect();
    const release = new Promise<void>((resolve) =>
      setTimeout(() => {
        held.release();
        resolve();
      }, 25),
    );
    try {
      const read = measureDatabaseRead(
        pool,
        'test.read',
        (client) => client.query('select 1'),
        (timing) => timings.push(timing),
      );
      await read;
    } finally {
      await release;
    }
    expect(timings).toEqual([
      {
        operation: 'test.read',
        poolWaitMs: expect.any(Number),
        queryMs: expect.any(Number),
        outcome: 'ok',
      },
    ]);
    expect(timings[0]?.poolWaitMs).toBeGreaterThanOrEqual(15);
    expect(pool.idleCount).toBe(1);
    await expect(
      measureDatabaseRead(
        pool,
        'test.error',
        (db) => db.query('select 1 / 0'),
        (timing) => timings.push(timing),
      ),
    ).rejects.toMatchObject({ code: '22012' });
    expect(timings[1]).toMatchObject({ operation: 'test.error', outcome: 'error' });
    await expect(pool.query('select 1')).resolves.toMatchObject({ rowCount: 1 });
  } finally {
    await pool.end();
  }
});

it('verifica o certificado do Supavisor com a CA oficial', async () => {
  const pool = createPool(
    'postgres://pdv:test@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require',
  );

  try {
    expect(pool.options.ssl).toMatchObject({ rejectUnauthorized: true });
    const ssl = pool.options.ssl;
    if (typeof ssl !== 'object' || typeof ssl.ca !== 'string') {
      throw new Error('CA do Supabase ausente');
    }
    expect(new X509Certificate(ssl.ca).subject).toContain('CN=Supabase Root 2021 CA');
    expect(pool.options.connectionString).not.toContain('sslmode');
  } finally {
    await pool.end();
  }
});

it('mantém a configuração de TLS de outros provedores', async () => {
  const url = 'postgres://pdv:test@example.com/postgres?sslmode=verify-full';
  const pool = createPool(url);

  try {
    expect(pool.options.connectionString).toBe(url);
    expect(pool.options.ssl).toBeUndefined();
  } finally {
    await pool.end();
  }
});
