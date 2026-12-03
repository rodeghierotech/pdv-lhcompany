import { X509Certificate } from 'node:crypto';
import { expect, it } from 'vitest';
import { createPool } from '../src/db/pool.js';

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
