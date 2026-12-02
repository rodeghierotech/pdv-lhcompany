import { loadEnv } from '../config/env.js';
import { runMigrations } from '../db/migrate.js';
import { createPool } from '../db/pool.js';

const env = loadEnv();
if (env.NODE_ENV === 'production' && !env.DATABASE_URL_MIGRATIONS) {
  throw new Error(
    'Defina DATABASE_URL_MIGRATIONS com a conexão direta para aplicar migrations em produção',
  );
}
const migrationUrl = env.DATABASE_URL_MIGRATIONS ?? env.DATABASE_URL;
const endpoint = new URL(migrationUrl);
if (endpoint.hostname.endsWith('.pooler.supabase.com') && endpoint.port === '6543') {
  throw new Error('Migrations precisam de conexão direta ou pooler em modo sessão');
}
const pool = createPool(migrationUrl, undefined, { max: 1 });

try {
  const { applied, skipped } = await runMigrations(pool);
  console.log(`Migrations aplicadas: ${applied.length ? applied.join(', ') : 'nenhuma'}`);
  console.log(`Já existentes: ${skipped.length}`);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
