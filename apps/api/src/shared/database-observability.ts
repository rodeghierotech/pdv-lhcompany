import type { FastifyRequest } from 'fastify';
import type { DatabaseTiming, ObserveDatabaseTiming } from '../db/pool.js';

export async function logDatabaseReads<T>(
  request: FastifyRequest,
  run: (observe: ObserveDatabaseTiming) => Promise<T>,
): Promise<T> {
  const reads: DatabaseTiming[] = [];
  try {
    return await run((timing) => reads.push(timing));
  } finally {
    if (reads.length > 0) {
      const failed = reads.some(({ outcome }) => outcome === 'error');
      const level = failed ? 'warn' : 'info';
      request.log[level](
        {
          event: 'database.read',
          route: request.routeOptions.url,
          deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
          revision: process.env.VERCEL_GIT_COMMIT_SHA,
          reads,
        },
        'tempos de leitura do banco',
      );
    }
  }
}
