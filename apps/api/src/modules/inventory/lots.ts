import { createHash } from 'node:crypto';
import type pg from 'pg';
import type { StockDeliveryInput, StockLotChoice, StockLotDTO, StockLotQuery } from '@pdv/shared';
import { lockKey, many, maybeOne, one, withTransaction } from '../../db/pool.js';
import type { Db } from '../../db/pool.js';
import { errors } from '../../shared/errors.js';
import { escapeLike } from '../../shared/validate.js';
import { recordAudit } from '../audit/service.js';

export async function correctInitialImportLotCosts(
  db: Db,
  {
    variantId,
    reason,
    cost,
    apply,
  }: { variantId: string; reason: string; cost: number; apply: boolean },
) {
  const lots = await many<{ id: string; eligible: boolean }>(
    db,
    `select b.id, (b.unit_cost_cents = 0 and c.batch_id is null) as eligible
     from stock_batches b
     left join stock_lot_cost_corrections c on c.batch_id = b.id
     where b.variant_id = $1 and b.note = $2 and exists (
       select 1 from stock_movements m
       where m.batch_id = b.id and m.variant_id = $1 and m.type = 'entrada' and m.reason = $2
     )`,
    [variantId, reason],
  );
  const eligible = lots.filter((lot) => lot.eligible).map((lot) => lot.id);
  if (!apply || eligible.length === 0) {
    return { identified: lots.length > 0, changed: eligible };
  }
  await db.query('select variant_id from stock_levels where variant_id = $1 for update', [
    variantId,
  ]);
  const inserted = await many<{ batch_id: string }>(
    db,
    `insert into stock_lot_cost_corrections (batch_id, unit_cost_cents)
     select batch_id, $2 from unnest($1::uuid[]) as batches(batch_id)
     on conflict (batch_id) do nothing returning batch_id`,
    [eligible, cost],
  );
  return { identified: lots.length > 0, changed: inserted.map((row) => row.batch_id) };
}

export async function listLots(db: Db, query: StockLotQuery) {
  const params = [
    query.productId ?? null,
    query.variantId ?? null,
    query.q ? `%${escapeLike(query.q)}%` : null,
  ];
  const from = `
    from stock_batches b join stock_lot_balances s on s.batch_id = b.id
    join product_variants v on v.id = b.variant_id join products p on p.id = v.product_id
    where ($1::uuid is null or p.id = $1) and ($2::uuid is null or v.id = $2)
      and ($3::text is null or p.name ilike $3 or v.sku ilike $3 or b.lot_code ilike $3)`;
  const total = (await one<{ total: number }>(db, `select count(*)::int as total ${from}`, params))
    .total;
  const rows = await many<
    Omit<StockLotDTO, 'receivedAt' | 'totalCostCents'> & {
      receivedAt: Date;
      totalCostCents: string;
    }
  >(
    db,
    `select b.id, b.lot_code as code, s.balance, b.delivery_id as "deliveryId",
      p.id as "productId", p.name as "productName", v.id as "variantId", v.sku,
      v.price_cents as "priceCents", v.color, v.size,
      b.received_at as "receivedAt", greatest(coalesce(b.opening_balance, b.quantity), 0) as "receivedQuantity",
      s.unit_cost_cents as "unitCostCents", b.freight_cents as "freightCents", b.note,
      greatest(coalesce(b.opening_balance, b.quantity), 0)::bigint * s.unit_cost_cents + b.freight_cents as "totalCostCents"
     ${from} order by b.received_at desc, b.lot_code desc limit $4 offset $5`,
    [...params, query.pageSize, (query.page - 1) * query.pageSize],
  );
  return {
    items: rows.map((row) => ({
      ...row,
      receivedAt: row.receivedAt.toISOString(),
      totalCostCents: Number(row.totalCostCents),
    })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function registerDelivery(pool: pg.Pool, input: StockDeliveryInput, actorId: string) {
  const hash = createHash('sha256')
    .update(JSON.stringify({ ...input, actorId }))
    .digest('hex');
  return withTransaction(pool, async (tx) => {
    await lockKey(tx, `stock-delivery:${input.idempotencyKey}`);
    const existing = await maybeOne<{ id: string; request_hash: string }>(
      tx,
      'select id, request_hash from stock_deliveries where idempotency_key = $1',
      [input.idempotencyKey],
    );
    if (existing) {
      if (existing.request_hash !== hash) {
        throw errors.conflict(
          'IDEMPOTENCY_KEY_REUSED',
          'Esta chave já foi usada para outra entrega',
        );
      }
      return { id: existing.id, created: false };
    }
    const variants = [...new Set(input.items.map((item) => item.variantId))];
    const locked = await many(
      tx,
      'select variant_id from stock_levels where variant_id = any($1::uuid[]) order by variant_id for update',
      [variants],
    );
    if (locked.length !== variants.length) throw errors.notFound('Variante');
    const delivery = await one<{ id: string }>(
      tx,
      `insert into stock_deliveries (freight_cents, note, idempotency_key, request_hash, created_by)
           values ($1, $2, $3, $4, $5) returning id`,
      [input.freightCents, input.note ?? null, input.idempotencyKey, hash, actorId],
    );
    const quantity = input.items.reduce((sum, item) => sum + item.quantity, 0);
    const base = Math.floor(input.freightCents / quantity);
    let remainder = input.freightCents % quantity;
    for (const item of input.items) {
      const extra = Math.min(remainder, item.quantity);
      remainder -= extra;
      const batch = await one<{ id: string }>(
        tx,
        `insert into stock_batches (variant_id, quantity, unit_cost_cents, created_by, delivery_id, freight_cents, note)
             values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [
          item.variantId,
          item.quantity,
          item.unitCostCents,
          actorId,
          delivery.id,
          base * item.quantity + extra,
          input.note ?? null,
        ],
      );
      await tx.query(
        `insert into stock_movements (variant_id, type, quantity_delta, reason, batch_id, idempotency_key, actor_id)
         values ($1, 'entrada', $2, $3, $4, $5, $6)`,
        [
          item.variantId,
          item.quantity,
          input.note ?? 'Recebimento de entrega',
          batch.id,
          `delivery-lot:${batch.id}`,
          actorId,
        ],
      );
    }
    await recordAudit(tx, {
      actorId,
      action: 'stock.delivery',
      entity: 'stock_delivery',
      entityId: delivery.id,
      payload: { freightCents: input.freightCents, quantity, lotCount: input.items.length },
    });
    return { id: delivery.id, created: true };
  });
}

export async function sellableLots(db: Db, variantIds: string[]) {
  const rows = await many<
    StockLotChoice & {
      variantId: string;
      quantity: number;
      unit_cost_cents: number;
      freight_cents: number;
    }
  >(
    db,
    `select b.id, b.lot_code as code, s.balance, b.variant_id as "variantId",
            b.quantity, s.unit_cost_cents, b.freight_cents
     from stock_batches b join stock_lot_balances s on s.batch_id = b.id
     where b.variant_id = any($1::uuid[]) and s.balance > 0 order by b.received_at, b.lot_code`,
    [variantIds],
  );
  const grouped = new Map<string, StockLotChoice[]>();
  for (const { variantId, quantity, unit_cost_cents, freight_cents, ...lot } of rows) {
    const choices = grouped.get(variantId) ?? [];
    choices.push({
      ...lot,
      unitCostWithFreightCents: {
        min: unit_cost_cents + Math.floor(freight_cents / quantity),
        max: unit_cost_cents + Math.ceil(freight_cents / quantity),
      },
    });
    grouped.set(variantId, choices);
  }
  return grouped;
}
