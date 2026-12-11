import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  History,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { formatBRL } from '@pdv/shared';
import type { ProductDTO, VariantDTO } from '@pdv/shared';
import { CatalogRemovalDialog } from '@/components/CatalogRemovalDialog';
import { ErrorNotice, PageHeader, StockBadge } from '@/components/shared';
import { LoadingSkeleton } from '@/components/ui/skeleton';
import { StockAdjustDialog, StockEntryDialog, StockHistoryDialog } from '@/components/StockDialogs';
import {
  AddVariantDialog,
  EditVariantDialog,
  RemoveVariantDialog,
} from '@/components/VariantDialogs';
import { ProductLabelsDialog } from '@/components/ProductLabelsDialog';
import { Button } from '@/components/ui/button';
import { Badge, Card, Table, Td, Th } from '@/components/ui/display';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/lib/api';

type DialogState =
  | { kind: 'entry' | 'adjust' | 'history' | 'edit' | 'remove'; variant: VariantDTO }
  | { kind: 'add' }
  | { kind: 'remove-product' }
  | { kind: 'labels'; variantId?: string }
  | null;

export function ProductDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DialogState>(null);
  const close = (open: boolean) => !open && setDialog(null);

  const query = useQuery({
    queryKey: ['product', id],
    queryFn: () => api<{ product: ProductDTO }>(`/products/${id}`),
  });

  const productAction = useMutation({
    mutationFn: async (action: 'delete' | 'archive' | 'restore') => {
      const url = `/products/${id}`;
      if (action === 'delete') {
        await api(url, { method: 'DELETE' });
        return null;
      }
      return api<{ product: ProductDTO }>(url, {
        method: 'PATCH',
        body: { active: action === 'restore' },
      });
    },
    onSuccess: (updated, action) => {
      for (const queryKey of [['products'], ['low-stock'], ['pos-search']]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      if (updated) {
        queryClient.setQueryData(['product', id], updated);
        toast.success(action === 'restore' ? 'Produto reativado' : 'Produto arquivado');
      } else {
        toast.success('Produto excluído');
        navigate('/produtos', { replace: true });
      }
      setDialog(null);
    },
  });

  const product = query.data?.product;
  if (query.isLoading) return <LoadingSkeleton label="Carregando produto" />;
  if (!product) return <ErrorNotice error={query.error ?? new Error('Produto não encontrado')} />;

  const canWrite = can('product:write');
  const canEntry = can('stock:entry');
  const canAdjust = can('stock:adjust');

  return (
    <>
      <PageHeader
        title={product.name}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link to="/produtos">Voltar</Link>
            </Button>
            {can('stock:read') && (
              <Button variant="outline" asChild>
                <Link to={`/lotes?productId=${id}`}>Lotes e etiquetas</Link>
              </Button>
            )}
            {product.variants.length > 0 && (
              <Button variant="outline" onClick={() => setDialog({ kind: 'labels' })}>
                <Printer /> Etiquetas
              </Button>
            )}
            {canWrite && (
              <>
                <Button
                  variant="outline"
                  disabled={productAction.isPending}
                  onClick={() => productAction.mutate(product.active ? 'archive' : 'restore')}
                >
                  {product.active ? 'Desativar' : 'Reativar'}
                </Button>
                <Button
                  variant="outline"
                  disabled={productAction.isPending}
                  onClick={() => {
                    productAction.reset();
                    setDialog({ kind: 'remove-product' });
                  }}
                >
                  <Trash2 /> Remover produto
                </Button>
                <Button onClick={() => setDialog({ kind: 'add' })}>
                  <Plus /> Variante
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {product.active ? (
          <Badge variant="success">Ativo</Badge>
        ) : (
          <Badge variant="secondary">Inativo</Badge>
        )}
        <span>{product.categoryName ?? 'Sem categoria'}</span>
        {product.description && <span>· {product.description}</span>}
      </div>
      {dialog?.kind !== 'remove-product' && <ErrorNotice error={productAction.error} />}

      {dialog?.kind === 'remove-product' && (
        <CatalogRemovalDialog
          title={`Remover produto ${product.name}`}
          description="A exclusão é definitiva e inclui todas as variantes. Se alguma tiver histórico ou vínculos, você pode arquivar o produto e preservar os registros."
          canArchive={product.active}
          pending={productAction.isPending}
          error={productAction.error}
          onAction={(action) => productAction.mutate(action)}
          onOpenChange={(open) => {
            if (!open) productAction.reset();
            close(open);
          }}
        />
      )}

      <Card>
        <Table>
          <thead>
            <tr>
              <Th>SKU</Th>
              <Th>Tam. / Cor</Th>
              <Th className="text-right">Preço</Th>
              <Th className="text-right">Custo</Th>
              <Th className="text-right">Estoque</Th>
              <Th>Situação</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {product.variants.length === 0 && (
              <tr>
                <Td colSpan={7} className="text-center text-muted-foreground">
                  Nenhuma variante cadastrada.
                </Td>
              </tr>
            )}
            {product.variants.map((v) => (
              <tr key={v.id} className={v.active ? undefined : 'opacity-60'}>
                <Td>
                  <div className="font-medium">{v.sku}</div>
                  {v.barcode && <div className="text-xs text-muted-foreground">{v.barcode}</div>}
                </Td>
                <Td>{[v.size, v.color].filter(Boolean).join(' / ') || '—'}</Td>
                <Td className="text-right tabular-nums">{formatBRL(v.priceCents)}</Td>
                <Td className="text-right tabular-nums text-muted-foreground">
                  {formatBRL(v.costCents)}
                </Td>
                <Td className="text-right text-base font-semibold tabular-nums">{v.stock}</Td>
                <Td>
                  {v.active ? (
                    <StockBadge stock={v.stock} min={v.minStock} />
                  ) : (
                    <Badge variant="secondary">Inativa</Badge>
                  )}
                </Td>
                <Td>
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Etiqueta de ${v.sku}`}
                      onClick={() => setDialog({ kind: 'labels', variantId: v.id })}
                    >
                      <Printer />
                    </Button>
                    {canEntry && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Entrada de estoque ${v.sku}`}
                        onClick={() => setDialog({ kind: 'entry', variant: v })}
                      >
                        <PackagePlus />
                      </Button>
                    )}
                    {canAdjust && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Ajustar estoque ${v.sku}`}
                        onClick={() => setDialog({ kind: 'adjust', variant: v })}
                      >
                        <SlidersHorizontal />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Histórico ${v.sku}`}
                      onClick={() => setDialog({ kind: 'history', variant: v })}
                    >
                      <History />
                    </Button>
                    {canWrite && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Editar ${v.sku}`}
                          onClick={() => setDialog({ kind: 'edit', variant: v })}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Remover ${v.sku}`}
                          onClick={() => setDialog({ kind: 'remove', variant: v })}
                        >
                          <Trash2 />
                        </Button>
                      </>
                    )}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {dialog?.kind === 'add' && <AddVariantDialog product={product} open onOpenChange={close} />}
      {dialog?.kind === 'labels' && (
        <ProductLabelsDialog
          product={product}
          variantId={dialog.variantId}
          canWrite={canWrite}
          onOpenChange={close}
        />
      )}
      {dialog?.kind === 'entry' && (
        <StockEntryDialog
          key={dialog.variant.id}
          variant={dialog.variant}
          open
          onOpenChange={close}
        />
      )}
      {dialog?.kind === 'adjust' && (
        <StockAdjustDialog
          key={dialog.variant.id}
          variant={dialog.variant}
          open
          onOpenChange={close}
        />
      )}
      {dialog?.kind === 'history' && (
        <StockHistoryDialog
          key={dialog.variant.id}
          variant={dialog.variant}
          open
          onOpenChange={close}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EditVariantDialog
          key={dialog.variant.id}
          variant={dialog.variant}
          productId={product.id}
          open
          onOpenChange={close}
        />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveVariantDialog productId={product.id} variant={dialog.variant} onOpenChange={close} />
      )}
    </>
  );
}
