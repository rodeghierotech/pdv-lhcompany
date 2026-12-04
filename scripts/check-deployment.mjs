const apiUrl = process.env.PDV_API_URL;
const webUrl = process.env.PDV_WEB_URL;
const email = process.env.PDV_MONITOR_EMAIL;
const password = process.env.PDV_MONITOR_PASSWORD;
const maxMs = Number(process.env.PDV_MONITOR_MAX_MS ?? 3000);
const results = [];

if (!apiUrl || !webUrl || !Number.isFinite(maxMs) || maxMs <= 0) {
  throw new Error('Informe PDV_API_URL, PDV_WEB_URL e um limite de latência positivo.');
}
if (Boolean(email) !== Boolean(password)) {
  throw new Error('Configure as duas credenciais do monitor ou deixe ambas vazias.');
}

async function check(name, url, { inspect, ...init } = {}) {
  const start = performance.now();
  let status;
  let valid = false;
  let data;
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    status = response.status;
    if (response.ok) {
      data = await inspect(response);
      valid = data !== false;
    }
  } catch {
    // O relatório não inclui payloads, credenciais, tokens ou erros do transporte.
  }
  const durationMs = Math.round(performance.now() - start);
  results.push({ name, status: status ?? null, durationMs, ok: valid && durationMs <= maxMs });
  return valid ? data : undefined;
}

await Promise.all([
  check('Página de login', new URL('/login', webUrl), {
    inspect: async (response) => (await response.text()).includes('PDV LH Company'),
  }),
  check('API e PostgreSQL', new URL('/health', apiUrl), {
    inspect: async (response) => (await response.json()).status === 'ok',
  }),
]);

if (email && password) {
  const token = await check('Autenticação', new URL('/auth/login', apiUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
    inspect: async (response) => {
      const data = await response.json();
      return typeof data.token === 'string' && data.token.length > 0 ? data.token : false;
    },
  });
  if (token) {
    const headers = { authorization: `Bearer ${token}` };
    await Promise.all(
      [
        ['Catálogo', '/products?page=1&pageSize=20'],
        ['Busca do PDV', '/pos/variants?q=camiseta'],
      ].map(([name, path]) =>
        check(name, new URL(path, apiUrl), {
          headers,
          inspect: async (response) => Array.isArray((await response.json()).items),
        }),
      ),
    );
  }
} else {
  results.push({ name: 'Autenticação e catálogo', skipped: true });
}

process.stdout.write(
  `${JSON.stringify({ checkedAt: new Date().toISOString(), maxMs, results }, null, 2)}\n`,
);
if (results.some(({ ok }) => ok === false)) process.exitCode = 1;
