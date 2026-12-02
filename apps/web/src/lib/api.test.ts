import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setReachabilityHandler } from './api';

afterEach(() => {
  setReachabilityHandler(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('disponibilidade da API', () => {
  it.each([502, 503, 504, 200])(
    'trata página do proxy com status %i como indisponibilidade',
    async (status) => {
      const reachable = vi.fn();
      setReachabilityHandler(reachable);
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response('<html>Proxy</html>', { status })),
      );

      await expect(api('/sales', { method: 'POST' })).rejects.toMatchObject({ isNetwork: true });
      expect(reachable.mock.calls).toEqual([[false]]);
    },
  );

  it('trata health degradado como offline e volta online quando o banco responde', async () => {
    const reachable = vi.fn();
    setReachabilityHandler(reachable);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ status: 'degraded' }, { status: 503 }))
        .mockResolvedValueOnce(Response.json({ status: 'ok' })),
    );

    await expect(api('/health')).rejects.toMatchObject({ isNetwork: true });
    await expect(api('/health')).resolves.toEqual({ status: 'ok' });
    expect(reachable.mock.calls).toEqual([[false], [true]]);
  });

  it('preserva conflito de venda para o operador resolver', async () => {
    const reachable = vi.fn();
    setReachabilityHandler(reachable);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: { code: 'PRICE_CHANGED', message: 'Preço alterado' } },
            { status: 409 },
          ),
        ),
    );

    await expect(api('/sales', { method: 'POST' })).rejects.toMatchObject({
      status: 409,
      code: 'PRICE_CHANGED',
      isNetwork: false,
    });
    expect(reachable.mock.calls).toEqual([[true]]);
  });

  it('aplica timeout também quando os cabeçalhos chegam e o corpo trava', async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    const fetch = vi.fn((_url: URL, init: RequestInit) =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(stream) {
              init.signal?.addEventListener('abort', () => stream.error(init.signal?.reason), {
                once: true,
              });
            },
          }),
        ),
      ),
    );
    vi.stubGlobal('fetch', fetch);

    const result = expect(api('/sales', { method: 'POST' })).rejects.toMatchObject({
      isNetwork: true,
    });
    controller.abort();
    await result;
    expect(timeout).toHaveBeenCalledWith(8_000);
  });
});
