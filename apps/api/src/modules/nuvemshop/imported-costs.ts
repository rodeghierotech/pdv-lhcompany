import { createHash } from 'node:crypto';
import { lockKey, many, withTransaction } from '../../db/pool.js';
import { errors } from '../../shared/errors.js';
import { getConnection } from './deps.js';
import type { NuvemshopDeps } from './deps.js';
import { recordAudit } from '../audit/service.js';
import { correctInitialImportLotCosts } from '../inventory/lots.js';
import { fillMissingVariantCost } from '../catalog/service.js';
import type { RemoteVariant } from './types.js';

const normalizeSku = (sku: string) => sku.trim().toLocaleLowerCase('en-US');
const importReason = 'Importação inicial Nuvemshop';

export async function correctImportedCosts(
  deps: NuvemshopDeps,
  storeId: string,
  apply: boolean,
  actorId: string | null = null,
) {
  const connection = await getConnection(deps.pool);
  if (
    connection?.status !== 'ativa' ||
    connection.external_store_id !== storeId ||
    !connection.access_token_enc
  ) {
    throw errors.conflict(
      'INTEGRATION_NOT_ACTIVE',
      'A conexão ativa da Nuvemshop não corresponde à loja solicitada',
    );
  }
  const api = deps.makeApi({
    storeId,
    accessToken: deps.cipher.decrypt(connection.access_token_enc),
  });

  const bySku = new Map<string, RemoteVariant[]>();
  for (let page = 1; ; page++) {
    const { items, hasMore } = await api.listProducts(page);
    for (const product of items) {
      for (const variant of product.variants) {
        const sku = normalizeSku(variant.sku ?? '');
        if (!sku) continue;
        const matches = bySku.get(sku) ?? [];
        matches.push(variant);
        bySku.set(sku, matches);
      }
    }
    if (!hasMore) break;
    if (page >= 200) throw new Error('A leitura do catálogo excedeu o limite de páginas');
  }

  return withTransaction(deps.pool, async (tx) => {
    if (apply) await lockKey(tx, `nuvemshop:imported-costs:${storeId}`);
    else await tx.query('set transaction read only');
    const current = await getConnection(tx);
    if (
      current?.status !== 'ativa' ||
      current.external_store_id !== storeId ||
      current.access_token_enc !== connection.access_token_enc
    ) {
      throw errors.conflict(
        'INTEGRATION_CONNECTION_CHANGED',
        'A conexão da loja mudou durante a leitura do catálogo',
      );
    }
    const links = await many<{
      variant_id: string;
      sku: string;
      external_product_id: string;
      external_variant_id: string;
      idempotency_key: string | null;
      cost_cents: number;
    }>(
      tx,
      `select v.id as variant_id, v.sku, v.cost_cents, p.idempotency_key,
              l.external_product_id, l.external_variant_id
       from external_variant_links l
       join product_variants v on v.id = l.local_variant_id
       join products p on p.id = v.product_id
       where l.provider = 'nuvemshop' and l.status = 'ativo'
       order by v.id`,
    );
    const result = { checked: links.length, variants: 0, lots: 0 };
    for (const link of links) {
      const matches = bySku.get(normalizeSku(link.sku));
      if (matches?.length !== 1) continue;
      const [remote] = matches;
      if (
        !remote ||
        remote.id !== link.external_variant_id ||
        remote.productId !== link.external_product_id
      )
        continue;
      const cost = remote.costCents;
      if (cost === null || !Number.isInteger(cost) || cost <= 0 || cost > 2_147_483_647) continue;

      const initialLots = await correctInitialImportLotCosts(tx, {
        variantId: link.variant_id,
        reason: importReason,
        cost,
        apply,
      });
      const importKey = `nuvemshop:${createHash('sha256')
        .update(`${storeId}:${remote.productId}`)
        .digest('hex')}`;
      const imported = initialLots.identified || link.idempotency_key === importKey;
      const variantChanged =
        imported &&
        link.cost_cents === 0 &&
        (!apply || (await fillMissingVariantCost(tx, link.variant_id, cost)));
      result.variants += Number(variantChanged);
      result.lots += initialLots.changed.length;
      if (apply && (variantChanged || initialLots.changed.length > 0)) {
        await recordAudit(tx, {
          actorId,
          action: 'nuvemshop.imported_cost.correct',
          entity: 'variant',
          entityId: link.variant_id,
          payload: {
            storeId,
            sku: link.sku,
            costCents: cost,
            variantChanged,
            lotIds: initialLots.changed,
          },
        });
      }
    }
    return result;
  });
}
