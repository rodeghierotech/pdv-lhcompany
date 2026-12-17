import { createHash } from 'node:crypto';
import { many, maybeOne, one, withTransaction } from '../../db/pool.js';
import { AppError, errors, pgErrorCode } from '../../shared/errors.js';
import type { ProductCreateInput, VariantCreateInput } from '@pdv/shared';
import {
  addVariant,
  createProduct,
  findVariantByBarcode,
  findVariantBySku,
} from '../catalog/service.js';
import { recordAudit } from '../audit/service.js';
import { PROVIDER, activeApi, isMultiLocation } from './deps.js';
import type { NuvemshopDeps } from './deps.js';
import type { RemoteProduct, RemoteVariant } from './types.js';

type CatalogImportSkipReason =
  | 'sku_missing'
  | 'sku_invalid'
  | 'sku_duplicate'
  | 'local_variant_inactive'
  | 'local_variant_already_linked'
  | 'product_name_invalid'
  | 'price_unavailable'
  | 'stock_unavailable'
  | 'multiple_locations';

interface CatalogImportResult {
  variants: number;
  productsCreated: number;
  variantsCreated: number;
  variantsLinked: number;
  alreadyLinked: number;
  untrackedStock: number;
  generatedBarcodes: number;
  skippedVariants: number;
  skipped: Record<CatalogImportSkipReason, number>;
}

interface ImportCandidate {
  product: RemoteProduct;
  variant: RemoteVariant;
  sku: string;
  barcode: string | null;
  priceCents: number;
  costCents: number;
  initialStock: number;
}

const IMPORT_STOCK_REASON = 'Importação inicial Nuvemshop';
const SKU_PATTERN = /^[A-Za-z0-9._\-/]{1,64}$/;
const MAX_STOCK = 1_000_000;
const MAX_CENTS = 2_147_483_647;

/** Cadastra variantes ausentes, vincula por SKU e importa estoque inicial uma única vez. */
export async function importCatalog(
  deps: NuvemshopDeps,
  actorId: string,
): Promise<CatalogImportResult> {
  const ctx = await activeApi(deps);
  if (!ctx) throw errors.conflict('INTEGRATION_NOT_ACTIVE', 'Integração sem conexão ativa');
  const products: RemoteProduct[] = [];
  let total = 0;
  for (let page = 1; page <= 200; page++) {
    const { items, hasMore } = await ctx.api.listProducts(page);
    for (const p of items) {
      products.push(p);
      for (const v of p.variants) {
        await deps.pool.query(
          `insert into external_catalog_cache (provider, external_product_id, external_variant_id, sku, barcode, name, price_cents, stock)
           values ($1, $2, $3, $4, $5, $6, $7, $8)
           on conflict (provider, external_variant_id) do update
             set external_product_id = excluded.external_product_id, sku = excluded.sku, barcode = excluded.barcode,
                 name = excluded.name, price_cents = excluded.price_cents, stock = excluded.stock, fetched_at = now()`,
          [PROVIDER, p.id, v.id, v.sku, v.barcode, p.name, v.priceCents, v.stock],
        );
        total++;
      }
    }
    if (!hasMore) break;
  }

  const skuCounts = new Map<string, number>();
  const barcodeCounts = new Map<string, number>();
  for (const product of products) {
    for (const variant of product.variants) {
      const sku = variant.sku?.trim().toLocaleLowerCase('en-US');
      if (sku) skuCounts.set(sku, (skuCounts.get(sku) ?? 0) + 1);
      const barcode = variant.barcode?.trim();
      if (barcode) barcodeCounts.set(barcode, (barcodeCounts.get(barcode) ?? 0) + 1);
    }
  }

  const skipped: CatalogImportResult['skipped'] = {
    sku_missing: 0,
    sku_invalid: 0,
    sku_duplicate: 0,
    local_variant_inactive: 0,
    local_variant_already_linked: 0,
    product_name_invalid: 0,
    price_unavailable: 0,
    stock_unavailable: 0,
    multiple_locations: 0,
  };
  const result: CatalogImportResult = {
    variants: total,
    productsCreated: 0,
    variantsCreated: 0,
    variantsLinked: 0,
    alreadyLinked: 0,
    untrackedStock: 0,
    generatedBarcodes: 0,
    skippedVariants: 0,
    skipped,
  };
  const candidatesByProduct = new Map<string, ImportCandidate[]>();
  const skip = (reason: CatalogImportSkipReason) => {
    skipped[reason]++;
    result.skippedVariants++;
  };

  for (const product of products) {
    for (const variant of product.variants) {
      const sku = variant.sku?.trim() ?? '';
      if (!sku) {
        skip('sku_missing');
        continue;
      }
      if (!SKU_PATTERN.test(sku)) {
        skip('sku_invalid');
        continue;
      }
      if ((skuCounts.get(sku.toLocaleLowerCase('en-US')) ?? 0) > 1) {
        skip('sku_duplicate');
        continue;
      }

      const existingLink = await maybeOne<{ local_variant_id: string }>(
        deps.pool,
        `select local_variant_id from external_variant_links
         where provider = $1 and external_variant_id = $2 and status = 'ativo'`,
        [PROVIDER, variant.id],
      );
      if (existingLink) {
        result.alreadyLinked++;
        continue;
      }

      const local = await findVariantBySku(deps.pool, sku);
      if (local) {
        if (!local.active) {
          skip('local_variant_inactive');
          continue;
        }
        const localLink = await maybeOne<{ external_variant_id: string }>(
          deps.pool,
          `select external_variant_id from external_variant_links
           where provider = $1 and local_variant_id = $2 and status = 'ativo'`,
          [PROVIDER, local.id],
        );
        if (localLink) {
          skip('local_variant_already_linked');
          continue;
        }
        if (await isMultiLocation(ctx, variant.locationCount)) {
          skip('multiple_locations');
          continue;
        }
        try {
          await createLink(
            deps,
            actorId,
            {
              variantId: local.id,
              externalVariantId: variant.id,
            },
            variant,
          );
          result.variantsLinked++;
        } catch (error) {
          if (error instanceof AppError && error.code === 'ALREADY_LINKED') {
            result.alreadyLinked++;
            continue;
          }
          if (error instanceof AppError && error.code === 'MULTIPLE_LOCATIONS') {
            skip('multiple_locations');
            continue;
          }
          throw error;
        }
        continue;
      }

      const name = product.name.trim();
      if (name.length < 2 || name.length > 160) {
        skip('product_name_invalid');
        continue;
      }
      if (
        variant.priceCents === null ||
        !Number.isInteger(variant.priceCents) ||
        variant.priceCents < 0 ||
        variant.priceCents > MAX_CENTS
      ) {
        skip('price_unavailable');
        continue;
      }
      if (
        variant.stock !== null &&
        (!Number.isInteger(variant.stock) || variant.stock < 0 || variant.stock > MAX_STOCK)
      ) {
        skip('stock_unavailable');
        continue;
      }
      if (await isMultiLocation(ctx, variant.locationCount)) {
        skip('multiple_locations');
        continue;
      }

      const remoteBarcode = variant.barcode?.trim() ?? '';
      let barcode: string | null = remoteBarcode.length > 0 ? remoteBarcode : null;
      if (
        barcode &&
        (barcode.length > 64 ||
          (barcodeCounts.get(barcode) ?? 0) > 1 ||
          (await findVariantByBarcode(deps.pool, barcode)))
      ) {
        barcode = null;
      }
      if (!barcode) result.generatedBarcodes++;
      if (variant.stock === null) result.untrackedStock++;
      const candidates = candidatesByProduct.get(product.id) ?? [];
      candidates.push({
        product,
        variant,
        sku,
        barcode,
        priceCents: variant.priceCents,
        costCents:
          variant.costCents !== null &&
          Number.isInteger(variant.costCents) &&
          variant.costCents > 0 &&
          variant.costCents <= MAX_CENTS
            ? variant.costCents
            : 0,
        initialStock: variant.stock ?? 0,
      });
      candidatesByProduct.set(product.id, candidates);
    }
  }

  for (const [externalProductId, candidates] of candidatesByProduct) {
    const first = candidates[0]!;
    const toInput = (candidate: ImportCandidate): VariantCreateInput => ({
      sku: candidate.sku,
      ...(candidate.barcode ? { barcode: candidate.barcode } : {}),
      priceCents: candidate.priceCents,
      costCents: candidate.costCents,
      minStock: 0,
      initialStock: candidate.initialStock,
    });
    const firstBatch = candidates.slice(0, 100).map(toInput);
    const input: ProductCreateInput = {
      name: first.product.name.trim(),
      variants: firstBatch,
      idempotencyKey: `nuvemshop:${createHash('sha256')
        .update(`${ctx.conn.external_store_id}:${externalProductId}`)
        .digest('hex')}`,
    };
    const created = await createProduct(deps.pool, input, actorId, {
      initialStockReason: IMPORT_STOCK_REASON,
    });
    let localProduct = created.product;
    if (created.created) {
      result.productsCreated++;
      result.variantsCreated += firstBatch.length;
    }

    for (const candidate of candidates) {
      let localVariant = localProduct.variants.find(
        (item) => item.sku.toLocaleLowerCase('en-US') === candidate.sku.toLocaleLowerCase('en-US'),
      );
      if (!localVariant) {
        localProduct = await addVariant(deps.pool, localProduct.id, toInput(candidate), actorId, {
          initialStockReason: IMPORT_STOCK_REASON,
        });
        result.variantsCreated++;
        localVariant = localProduct.variants.find(
          (item) =>
            item.sku.toLocaleLowerCase('en-US') === candidate.sku.toLocaleLowerCase('en-US'),
        );
      }
      if (!localVariant) throw new Error('Variante recém-cadastrada não encontrada no catálogo');
      try {
        await createLink(
          deps,
          actorId,
          {
            variantId: localVariant.id,
            externalVariantId: candidate.variant.id,
          },
          candidate.variant,
        );
        result.variantsLinked++;
      } catch (error) {
        if (error instanceof AppError && error.code === 'ALREADY_LINKED') {
          result.alreadyLinked++;
          continue;
        }
        if (error instanceof AppError && error.code === 'MULTIPLE_LOCATIONS') {
          skip('multiple_locations');
          continue;
        }
        throw error;
      }
    }
  }

  return result;
}

export interface LinkOverviewRow {
  variantId: string;
  sku: string;
  productName: string;
  localStock: number;
  suggestionIssue: 'sku_not_found' | 'sku_duplicate' | 'variant_unavailable' | null;
  link: {
    id: string;
    externalProductId: string;
    externalVariantId: string;
    remoteStockSeen: number | null;
    status: string;
  } | null;
  suggestion: {
    externalProductId: string;
    externalVariantId: string;
    name: string;
    sku: string | null;
    stock: number | null;
  } | null;
}

export async function listLinkOverview(
  deps: NuvemshopDeps,
  filter: 'todos' | 'vinculados' | 'nao_vinculados',
  q: string | undefined,
): Promise<LinkOverviewRow[]> {
  const rows = await many<{
    variant_id: string;
    sku: string;
    product_name: string;
    local_stock: number;
    link_id: string | null;
    ext_product: string | null;
    ext_variant: string | null;
    seen: number | null;
    link_status: string | null;
    s_product: string | null;
    s_variant: string | null;
    s_name: string | null;
    s_sku: string | null;
    s_stock: number | null;
    s_match_count: number;
    s_available_count: number;
    product_active: boolean;
  }>(
    deps.pool,
    `select v.id as variant_id, v.sku, p.name as product_name, coalesce(sl.quantity, 0) as local_stock,
            l.id as link_id, l.external_product_id as ext_product, l.external_variant_id as ext_variant,
            l.remote_stock_seen as seen, l.status as link_status,
            c.external_product_id as s_product, c.external_variant_id as s_variant,
            c.name as s_name, c.sku as s_sku, c.stock as s_stock,
            c.match_count as s_match_count, c.available_count as s_available_count,
            p.active as product_active
     from product_variants v
     join products p on p.id = v.product_id
     left join stock_levels sl on sl.variant_id = v.id
     left join external_variant_links l on l.local_variant_id = v.id and l.provider = $1 and l.status = 'ativo'
     left join lateral (
        select count(*)::int as match_count,
               count(*) filter (where x.external_variant_id is null)::int as available_count,
               (array_agg(cc.external_product_id order by cc.external_variant_id)
                 filter (where x.external_variant_id is null))[1] as external_product_id,
               (array_agg(cc.external_variant_id order by cc.external_variant_id)
                 filter (where x.external_variant_id is null))[1] as external_variant_id,
               (array_agg(cc.name order by cc.external_variant_id)
                 filter (where x.external_variant_id is null))[1] as name,
               (array_agg(cc.sku order by cc.external_variant_id)
                 filter (where x.external_variant_id is null))[1] as sku,
               (array_agg(cc.stock order by cc.external_variant_id)
                 filter (where x.external_variant_id is null))[1] as stock
        from external_catalog_cache cc
        left join external_variant_links x
          on x.provider = cc.provider and x.external_variant_id = cc.external_variant_id and x.status = 'ativo'
        where cc.provider = $1 and l.id is null and lower(btrim(cc.sku)) = lower(btrim(v.sku))
          and p.active) c on true
     where v.active and ($2::text is null or v.sku ilike '%' || $2 || '%' or p.name ilike '%' || $2 || '%')
       and ($3 = 'todos' or ($3 = 'vinculados' and l.id is not null) or ($3 = 'nao_vinculados' and l.id is null))
     order by p.name, v.sku limit 300`,
    [PROVIDER, q ?? null, filter],
  );
  return rows.map((r) => ({
    variantId: r.variant_id,
    sku: r.sku,
    productName: r.product_name,
    localStock: r.local_stock,
    suggestionIssue: r.link_id
      ? null
      : !r.product_active
        ? 'variant_unavailable'
        : r.s_match_count > 1
          ? 'sku_duplicate'
          : r.s_match_count === 1 && r.s_available_count === 0
            ? 'variant_unavailable'
            : r.s_match_count === 0
              ? 'sku_not_found'
              : null,
    link: r.link_id
      ? {
          id: r.link_id,
          externalProductId: r.ext_product!,
          externalVariantId: r.ext_variant!,
          remoteStockSeen: r.seen,
          status: r.link_status!,
        }
      : null,
    suggestion:
      r.s_variant && r.s_match_count === 1 && r.s_available_count === 1 && r.product_active
        ? {
            externalProductId: r.s_product!,
            externalVariantId: r.s_variant,
            name: r.s_name!,
            sku: r.s_sku,
            stock: r.s_stock,
          }
        : null,
  }));
}

/**
 * Vincula pelos IDs externos (o SKU só sugere). Lê o estoque remoto como linha de base: a
 * diferença para o estoque local NÃO é sobrescrita; a reconciliação a expõe como pendência.
 */
export async function createLink(
  deps: NuvemshopDeps,
  actorId: string,
  input: { variantId: string; externalVariantId: string },
  remoteSnapshot?: RemoteVariant,
) {
  const local = await maybeOne<{ stock: number; sku: string; active: boolean }>(
    deps.pool,
    `select coalesce(sl.quantity, 0)::int as stock, v.sku, (v.active and p.active) as active
     from product_variants v
     join products p on p.id = v.product_id
     left join stock_levels sl on sl.variant_id = v.id
     where v.id = $1`,
    [input.variantId],
  );
  if (!local) throw errors.notFound('Variante local');
  if (!local.active)
    throw errors.unprocessable('LOCAL_VARIANT_UNAVAILABLE', 'A variante local está inativa');

  const existing = await maybeOne(
    deps.pool,
    `select id from external_variant_links
     where provider = $1 and status = 'ativo'
       and (local_variant_id = $2 or external_variant_id = $3)
     limit 1`,
    [PROVIDER, input.variantId, input.externalVariantId],
  );
  if (existing) throw errors.conflict('ALREADY_LINKED', 'Variante local ou remota já vinculada');

  const ctx = await activeApi(deps);
  if (!ctx) throw errors.conflict('INTEGRATION_NOT_ACTIVE', 'Integração sem conexão ativa');
  const cached = await maybeOne<{ external_product_id: string; sku: string | null }>(
    deps.pool,
    'select external_product_id, sku from external_catalog_cache where provider = $1 and external_variant_id = $2',
    [PROVIDER, input.externalVariantId],
  );
  if (!cached)
    throw errors.unprocessable(
      'REMOTE_VARIANT_UNKNOWN',
      'Variante remota desconhecida: importe o catálogo primeiro',
    );

  const normalizeSku = (sku: string | null) => sku?.trim().toLocaleLowerCase('en-US') ?? '';
  const localSku = normalizeSku(local.sku);
  const cachedSku = normalizeSku(cached.sku);
  if (!cachedSku) throw errors.unprocessable('SKU_NOT_FOUND', 'A variante remota não possui SKU');
  if (localSku !== cachedSku)
    throw errors.unprocessable('SKU_MISMATCH', 'O SKU local e o SKU remoto não correspondem');
  const duplicateSku = await maybeOne<{ count: string }>(
    deps.pool,
    `select count(*)::text as count from external_catalog_cache
     where provider = $1 and lower(btrim(sku)) = $2`,
    [PROVIDER, cachedSku],
  );
  if (Number(duplicateSku?.count ?? 0) > 1)
    throw errors.unprocessable('SKU_DUPLICATE', 'O SKU está duplicado no catálogo da Nuvemshop');

  const remote =
    remoteSnapshot?.id === input.externalVariantId &&
    remoteSnapshot.productId === cached.external_product_id
      ? remoteSnapshot
      : await ctx.api.getVariant(cached.external_product_id, input.externalVariantId);
  if (!remote)
    throw new AppError('REMOTE_VARIANT_GONE', 404, 'A variante não existe mais na Nuvemshop');
  if (remote.id !== input.externalVariantId || remote.productId !== cached.external_product_id)
    throw errors.conflict('REMOTE_VARIANT_MISMATCH', 'A identidade da variante remota mudou');
  const remoteSku = normalizeSku(remote.sku);
  if (!remoteSku) throw errors.unprocessable('SKU_NOT_FOUND', 'A variante remota não possui SKU');
  if (localSku !== remoteSku)
    throw errors.unprocessable('SKU_MISMATCH', 'O SKU local e o SKU remoto não correspondem');
  if (await isMultiLocation(ctx, remote.locationCount)) {
    throw errors.unprocessable(
      'MULTIPLE_LOCATIONS',
      'Variante com múltiplas locations não é suportada nesta versão',
    );
  }
  let linkId: string;
  try {
    linkId = await withTransaction(deps.pool, async (tx) => {
      const currentLocal = await maybeOne<{ sku: string; active: boolean }>(
        tx,
        `select v.sku, (v.active and p.active) as active
         from product_variants v
         join products p on p.id = v.product_id
         where v.id = $1
         for update of v, p`,
        [input.variantId],
      );
      if (!currentLocal) throw errors.notFound('Variante local');
      if (!currentLocal.active)
        throw errors.unprocessable('LOCAL_VARIANT_UNAVAILABLE', 'A variante local está inativa');
      if (normalizeSku(currentLocal.sku) !== remoteSku)
        throw errors.unprocessable('SKU_MISMATCH', 'O SKU local e o SKU remoto não correspondem');

      const activeLink = await maybeOne(
        tx,
        `select id from external_variant_links
         where provider = $1 and status = 'ativo'
           and (local_variant_id = $2 or external_variant_id = $3)
         limit 1`,
        [PROVIDER, input.variantId, input.externalVariantId],
      );
      if (activeLink)
        throw errors.conflict('ALREADY_LINKED', 'Variante local ou remota já vinculada');

      const link = await one<{ id: string }>(
        tx,
        `insert into external_variant_links (provider, local_variant_id, external_product_id, external_variant_id, external_sku, remote_stock_ack, remote_stock_seen, remote_seen_at, linked_by)
         values ($1, $2, $3, $4, $5, $6, $6, now(), $7) returning id`,
        [
          PROVIDER,
          input.variantId,
          cached.external_product_id,
          input.externalVariantId,
          remote.sku,
          remote.stock,
          actorId,
        ],
      );
      await recordAudit(tx, {
        actorId,
        action: 'integration.link',
        entity: 'external_variant_link',
        entityId: link.id,
        payload: { variantId: input.variantId, externalVariantId: input.externalVariantId },
      });
      return link.id;
    });
  } catch (err) {
    if (pgErrorCode(err) === '23505')
      throw errors.conflict('ALREADY_LINKED', 'Variante local ou remota já vinculada');
    throw err;
  }
  return {
    id: linkId,
    localStock: local.stock,
    remoteStock: remote.stock,
    divergence: remote.stock === null ? null : remote.stock - local.stock,
  };
}

export async function removeLink(
  deps: NuvemshopDeps,
  actorId: string,
  linkId: string,
): Promise<void> {
  const res = await deps.pool.query(
    `update external_variant_links set status = 'desvinculado', updated_at = now() where id = $1 and status = 'ativo' returning id`,
    [linkId],
  );
  if (!res.rowCount) throw errors.notFound('Vínculo');
  await deps.pool.query(
    `update integration_outbox set status = 'cancelado', note = 'vínculo removido' where link_id = $1 and status in ('pendente', 'falha', 'conflito')`,
    [linkId],
  );
  await recordAudit(deps.pool, {
    actorId,
    action: 'integration.unlink',
    entity: 'external_variant_link',
    entityId: linkId,
  });
}
