import type pg from 'pg';
import { lockKey, one } from '../../db/pool.js';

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
