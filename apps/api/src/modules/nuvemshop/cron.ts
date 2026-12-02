import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { CycleResult } from './worker.js';

export function isAuthorizedCron(header: string | undefined, secret: string): boolean {
  const token = /^Bearer ([^\s]+)$/i.exec(header ?? '')?.[1];
  if (!token) return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(token), digest(secret));
}

export function registerNuvemshopCron(
  app: FastifyInstance,
  secret: string | undefined,
  run: () => Promise<CycleResult>,
): void {
  if (!secret) return;
  app.post('/internal/cron/nuvemshop', async (request, reply) => {
    if (!isAuthorizedCron(request.headers.authorization, secret)) {
      return reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: 'Não autorizado' } });
    }
    try {
      const result = await run();
      request.log.info(result, 'ciclo agendado da Nuvemshop concluído');
      return { status: 'ok' };
    } catch {
      request.log.error('ciclo agendado da Nuvemshop falhou');
      return reply.code(503).send({
        error: { code: 'CRON_FAILED', message: 'Falha no processamento da integração' },
      });
    }
  });
}
