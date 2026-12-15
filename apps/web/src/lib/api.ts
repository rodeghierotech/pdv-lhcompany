import type { ApiErrorBody } from '@pdv/shared';

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3333';
const TOKEN_KEY = 'pdv.token';
const REQUEST_TIMEOUT_MS = 8_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
  /** Falha de rede/servidor indisponível (candidata a retentativa), ao contrário de erro de negócio. */
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // armazenamento indisponível: a sessão vale apenas até recarregar
  }
}

/** Notificado após a resposta: false quando a API está indisponível. */
let onReachability: ((reachable: boolean) => void) | null = null;
export function setReachabilityHandler(fn: ((reachable: boolean) => void) | null): void {
  onReachability = fn;
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorized = fn;
}

function unavailable(): ApiError {
  onReachability?.(false);
  return new ApiError(0, 'NETWORK', 'Sem conexão com o servidor');
}

async function request<T>(
  url: URL,
  init: RequestInit,
  timeoutMs: number,
  read: (response: Response) => Promise<T>,
): Promise<{ res: Response; data: T }> {
  let res: Response;
  let data: T;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if ([502, 503, 504].includes(res.status)) throw unavailable();
    data = await read(res);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw unavailable();
  }
  onReachability?.(true);
  return { res, data };
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text && (res.status === 204 || (res.status >= 400 && res.status < 500))) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    if (res.status >= 400 && res.status < 500) return null;
    throw unavailable();
  }
}

export async function api<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    query?: Record<string, unknown>;
    timeoutMs?: number;
    /** false: não envia o JWT nem trata 401 como logout (ex.: sincronização autenticada por grant). */
    auth?: boolean;
  } = {},
): Promise<T> {
  const url = new URL(path, API_URL);
  for (const [k, v] of Object.entries(options.query ?? {})) {
    if (v !== undefined && v !== '' && v !== null) url.searchParams.set(k, String(v));
  }
  const token = options.auth === false ? null : getToken();
  const { res, data } = await request(
    url,
    {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    },
    options.timeoutMs ?? REQUEST_TIMEOUT_MS,
    readJson,
  );
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    const externalAuthError =
      err?.code === 'NUVEMSHOP_AUTHENTICATION_FAILED' ||
      err?.code === 'NUVEMSHOP_PERMISSION_DENIED';
    if (res.status === 401 && token && !externalAuthError) onUnauthorized?.();
    throw new ApiError(
      res.status,
      err?.code ?? 'HTTP_ERROR',
      err?.message ?? `Erro ${res.status}`,
      err?.details,
    );
  }
  return data as T;
}

/** Baixa um arquivo autenticado (ex.: CSV) e dispara o download no navegador. */
export async function apiDownload(
  path: string,
  query: Record<string, unknown>,
  fallbackName: string,
): Promise<void> {
  const url = new URL(path, API_URL);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== '' && v !== null) url.searchParams.set(k, String(v));
  }
  const token = getToken();
  const { res, data } = await request(
    url,
    { headers: token ? { authorization: `Bearer ${token}` } : {} },
    DOWNLOAD_TIMEOUT_MS,
    async (response) => {
      if (!response.ok)
        return { error: ((await readJson(response)) as ApiErrorBody | null)?.error };
      if (!response.headers.get('content-type')?.startsWith('text/csv')) throw unavailable();
      return { blob: await response.blob() };
    },
  );
  if (!data.blob) {
    const err = data.error;
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Erro ${res.status}`);
  }
  const name =
    /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const objectUrl = URL.createObjectURL(data.blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
