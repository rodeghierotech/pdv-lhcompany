import type pg from 'pg';
import { lockKey, maybeOne, one } from '../../db/pool.js';

export async function deleteUnusedVariant(tx: pg.PoolClient, id: string) {
  // Usa a mesma ordem de bloqueio do estoque e das vendas antes de tocar na variante.
  await tx.query('select 1 from stock_levels where variant_id = $1 for update', [id]);
  return maybeOne<{ sku: string; barcode: string | null; product_id: string }>(
    tx,
    'delete from product_variants where id = $1 returning sku, barcode, product_id',
    [id],
  );
}

export async function deleteUnusedProduct(tx: pg.PoolClient, id: string) {
  const product = await maybeOne<{ name: string; idempotency_key: string | null }>(
    tx,
    'select name, idempotency_key from products where id = $1 for update',
    [id],
  );
  if (!product) return null;

  // Bloqueia os saldos na mesma ordem da venda e impede novos cadastros pelo lock do produto.
  await tx.query(
    `select s.variant_id from stock_levels s
     join product_variants v on v.id = s.variant_id
     where v.product_id = $1 order by v.id for update of s`,
    [id],
  );
  const { rows: variants } = await tx.query<{ id: string; sku: string; barcode: string | null }>(
    'delete from product_variants where product_id = $1 returning id, sku, barcode',
    [id],
  );
  await tx.query('delete from products where id = $1', [id]);
  return { product, variants };
}

// Serializa as escritas de código do catálogo, inclusive os códigos informados pelo cliente.
export function lockCatalogBarcodes(tx: pg.PoolClient) {
  return lockKey(tx, 'catalog:barcodes');
}

export async function nextInternalBarcode(tx: pg.PoolClient, reserved: string[] = []) {
  for (;;) {
    const { barcode, available } = await one<{ barcode: string; available: boolean }>(
      tx,
      `with candidate as (
         select 'LH' || lpad(nextval('catalog_barcode_seq')::text, 10, '0') as barcode
       )
       select barcode,
         barcode <> all($1::text[]) and not exists (
           select 1 from product_variants where product_variants.barcode = candidate.barcode
         ) as available
       from candidate`,
      [reserved],
    );
    if (available) return barcode;
  }
}
