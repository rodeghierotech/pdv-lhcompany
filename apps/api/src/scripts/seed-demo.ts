import { z } from 'zod';
import { createRuntime } from '../runtime.js';

const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
if (
  !['127.0.0.1', 'localhost'].includes(databaseUrl.hostname) ||
  !/^\/pdv_demo_[a-z0-9_]+$/.test(databaseUrl.pathname) ||
  process.env.NODE_ENV !== 'production'
) {
  throw new Error('Use um banco pdv_demo_* local e NODE_ENV=production para carregar o seed.');
}

const credentials = z.object({ email: z.string().email(), password: z.string().min(10) }).parse({
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
});

const catalog = [
  {
    name: 'Camiseta Essential',
    sku: 'DEMO-CAM-PRE-M',
    size: 'M',
    color: 'Preta',
    price: 6990,
    stock: 24,
  },
  {
    name: 'Camiseta Oversized',
    sku: 'DEMO-OVE-ARE-G',
    size: 'G',
    color: 'Areia',
    price: 8990,
    stock: 18,
  },
  {
    name: 'Bermuda Sarja',
    sku: 'DEMO-BER-VER-42',
    size: '42',
    color: 'Verde',
    price: 11990,
    stock: 12,
  },
  {
    name: 'Moletom Urban',
    sku: 'DEMO-MOL-CIN-G',
    size: 'G',
    color: 'Cinza',
    price: 17990,
    stock: 8,
  },
  { name: 'Boné Logo', sku: 'DEMO-BON-PRE-U', size: 'U', color: 'Preto', price: 4990, stock: 3 },
  {
    name: 'Meia Cano Alto',
    sku: 'DEMO-MEI-BRA-U',
    size: 'U',
    color: 'Branca',
    price: 2490,
    stock: 20,
  },
] as const;

const sales = [
  { indexes: [0, 5], method: 'pix' },
  { indexes: [1], method: 'dinheiro' },
  { indexes: [2, 4], method: 'debito' },
  { indexes: [3], method: 'credito' },
  { indexes: [0, 1], method: 'pix' },
  { indexes: [4, 5], method: 'dinheiro' },
] as const;

const { app, pool } = await createRuntime();
let token = '';

async function request(method: 'GET' | 'POST', url: string, payload?: object): Promise<unknown> {
  const response = await app.inject({
    method,
    url,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    ...(payload ? { payload } : {}),
  });
  if (response.statusCode >= 300) {
    throw new Error(`${method} ${url}: HTTP ${response.statusCode} ${response.body}`);
  }
  return response.json();
}

try {
  const existing = await pool.query<{ populated: boolean }>(
    'select exists(select 1 from products) or exists(select 1 from sales) or exists(select 1 from cash_sessions) as populated',
  );
  if (existing.rows[0]?.populated) {
    throw new Error('O seed exige um banco demo recém-migrado, sem catálogo, vendas ou caixas.');
  }

  token = z
    .object({ token: z.string() })
    .parse(await request('POST', '/auth/login', credentials)).token;
  const variants: string[] = [];
  for (const product of catalog) {
    const created = await request('POST', '/products', {
      idempotencyKey: `demo-product-${product.sku}`,
      name: product.name,
      variants: [
        {
          sku: product.sku,
          size: product.size,
          color: product.color,
          priceCents: product.price,
          minStock: 3,
        },
      ],
    });
    const {
      product: {
        variants: [variant],
      },
    } = z
      .object({
        product: z.object({ variants: z.tuple([z.object({ id: z.string().uuid() })]) }),
      })
      .parse(created);
    variants.push(variant.id);
    await request('POST', '/stock/entries', {
      idempotencyKey: `demo-stock-${product.sku}`,
      variantId: variant.id,
      quantity: product.stock,
      unitCostCents: Math.floor(product.price / 2),
    });
  }

  const { session } = z.object({ session: z.object({ id: z.string().uuid() }) }).parse(
    await request('POST', '/cash/open', {
      idempotencyKey: 'demo-cash-open-history',
      openingCents: 10000,
    }),
  );
  for (const [index, sale] of sales.entries()) {
    const items = sale.indexes.map((productIndex) => ({
      variantId: variants[productIndex],
      quantity: 1,
      unitPriceCents: catalog[productIndex].price,
      discountCents: 0,
    }));
    await request('POST', '/sales', {
      idempotencyKey: `demo-sale-${index + 1}`,
      items,
      payments: [
        {
          method: sale.method,
          amountCents: items.reduce((sum, item) => sum + item.unitPriceCents, 0),
        },
      ],
    });
  }
  const { report } = z
    .object({ report: z.object({ expectedCashCents: z.number().int() }) })
    .parse(await request('GET', '/cash/current'));
  await request('POST', `/cash/sessions/${session.id}/close`, {
    idempotencyKey: 'demo-cash-close-history',
    countedCents: report.expectedCashCents,
  });
  await request('POST', '/cash/open', {
    idempotencyKey: 'demo-cash-open-presentation',
    openingCents: 10000,
  });
  console.log(
    `Demo carregada: ${catalog.length} produtos, ${sales.length} vendas, um caixa fechado e um aberto.`,
  );
} finally {
  await app.close();
  await pool.end();
}
