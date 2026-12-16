import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { formatBRL, parseBRLToCents } from '@pdv/shared';
import type { Paginated, ProductDTO, StockLotDTO } from '@pdv/shared';
import { LabelQueue } from '@/components/LabelQueue';
import { ErrorNotice, PageHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Badge, Card, Table, Td, Th } from '@/components/ui/display';
import { Field, Input, Select } from '@/components/ui/form';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/lib/api';
import { parseLabelLayout, printLabels } from '@/lib/printLabels';
import type { LabelLayout } from '@/lib/printLabels';
import { formatDateTime, newIdempotencyKey } from '@/lib/utils';
import { centsToInput } from '@/lib/variantForm';

type DeliveryLine = {
  key: string;
  variantId: string;
  name: string;
  quantity: string;
  cost: string;
};

function DeliveryDialog({ productId, close }: { productId?: string; close: () => void }) {
  const queryClient = useQueryClient();
  const key = useRef(newIdempotencyKey());
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<DeliveryLine[]>([]);
  const [freight, setFreight] = useState('');
  const [note, setNote] = useState('');
  const products = useQuery({
    queryKey: ['delivery-products', productId, search.trim()],
    queryFn: async () =>
      productId
        ? [(await api<{ product: ProductDTO }>(`/products/${productId}`)).product]
        : (
            await api<Paginated<ProductDTO>>('/products', {
              query: { q: search.trim(), pageSize: 10 },
            })
          ).items,
  });
  const variants =
    products.data?.flatMap((product) =>
      product.variants.map((v) => ({
        ...v,
        name: [product.name, v.sku, v.color, v.size].filter(Boolean).join(' · '),
      })),
    ) ?? [];
  const parsed = lines.map((line) => ({
    variantId: line.variantId,
    quantity: Number(line.quantity),
    unitCostCents: parseBRLToCents(line.cost),
  }));
  const freightCents = freight.trim() ? parseBRLToCents(freight) : 0;
  const valid =
    parsed.length > 0 &&
    freightCents !== null &&
    freightCents >= 0 &&
    parsed.every(
      (line) =>
        Number.isInteger(line.quantity) &&
        line.quantity > 0 &&
        line.quantity <= 1_000_000 &&
        line.unitCostCents !== null &&
        line.unitCostCents >= 0,
    );
  const save = useMutation({
    mutationFn: () =>
      api('/stock/deliveries', {
        method: 'POST',
        body: { idempotencyKey: key.current, items: parsed, freightCents, note: note.trim() },
      }),
    onSuccess: () => {
      for (const key of ['lots', 'product', 'products', 'low-stock', 'movements', 'pos-search']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast.success('Entrega registrada');
      close();
    },
  });

  return (
    <DialogContent
      title="Receber entrega"
      description="Informe as peças recebidas e o frete total da entrega."
      closeDisabled={save.isPending}
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !save.isPending) save.mutate();
        }}
      >
        {!productId && (
          <Field label="Buscar produto ou SKU" htmlFor="delivery-search">
            <Input
              id="delivery-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
        )}
        <Field label="Adicionar variante" htmlFor="delivery-variant">
          <Select
            id="delivery-variant"
            value=""
            disabled={lines.length >= 100}
            onChange={(event) => {
              const variant = variants.find((v) => v.id === event.target.value);
              if (variant)
                setLines([
                  ...lines,
                  {
                    key: newIdempotencyKey(),
                    variantId: variant.id,
                    name: variant.name,
                    quantity: '1',
                    cost: centsToInput(variant.costCents),
                  },
                ]);
            }}
          >
            <option value="">Selecione uma variante</option>
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        </Field>
        <ErrorNotice error={products.error} />
        {lines.map((line, index) => (
          <div key={line.key} className="space-y-2 rounded-md border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{line.name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remover linha ${index + 1}`}
                onClick={() => setLines(lines.filter((item) => item.key !== line.key))}
              >
                <Trash2 />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Quantidade" htmlFor={`delivery-quantity-${index}`}>
                <Input
                  id={`delivery-quantity-${index}`}
                  type="number"
                  min={1}
                  max={1_000_000}
                  value={line.quantity}
                  onChange={(event) =>
                    setLines(
                      lines.map((item) =>
                        item.key === line.key ? { ...item, quantity: event.target.value } : item,
                      ),
                    )
                  }
                />
              </Field>
              <Field label="Custo unitário (R$)" htmlFor={`delivery-cost-${index}`}>
                <Input
                  id={`delivery-cost-${index}`}
                  inputMode="decimal"
                  value={line.cost}
                  onChange={(event) =>
                    setLines(
                      lines.map((item) =>
                        item.key === line.key ? { ...item, cost: event.target.value } : item,
                      ),
                    )
                  }
                />
              </Field>
            </div>
          </div>
        ))}
        <Field
          label="Frete total (R$)"
          htmlFor="delivery-freight"
          hint="Dividido pela quantidade de peças da entrega."
        >
          <Input
            id="delivery-freight"
            inputMode="decimal"
            placeholder="0,00"
            value={freight}
            onChange={(event) => setFreight(event.target.value)}
          />
        </Field>
        <Field label="Observação" htmlFor="delivery-note">
          <Input
            id="delivery-note"
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        <ErrorNotice error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={save.isPending} onClick={close}>
            Voltar
          </Button>
          <Button type="submit" disabled={!valid || save.isPending}>
            Registrar entrega
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function LotLabelsDialog({ items }: { items: StockLotDTO[] }) {
  const [layout, setLayout] = useState<LabelLayout>('roll');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const jobs = items.map((lot) => ({
    product: lot.productName,
    detail: [lot.color, lot.size, `Lote ${lot.code}`].filter(Boolean).join(' · '),
    priceCents: lot.priceCents,
    barcode: lot.code,
    copies: Number(counts[lot.id] ?? '1'),
  }));
  const total = jobs.reduce((sum, lot) => sum + lot.copies, 0);
  const valid =
    total > 0 &&
    total <= 500 &&
    jobs.every((lot) => Number.isInteger(lot.copies) && lot.copies >= 0 && lot.copies <= 100);
  const selectedJobs = jobs.filter((job) => job.copies > 0);
  return (
    <DialogContent
      title="Etiquetas por lote"
      description="Informe até 100 cópias por lote e até 500 no total. Cada cópia ocupa um adesivo."
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid)
            printLabels(selectedJobs, layout, () =>
              toast.error('Não foi possível abrir a impressão'),
            );
        }}
      >
        {items.map((lot) => (
          <Field key={lot.id} label={`${lot.sku} · ${lot.code}`} htmlFor={`lot-copies-${lot.id}`}>
            <Input
              id={`lot-copies-${lot.id}`}
              type="number"
              min={0}
              max={100}
              value={counts[lot.id] ?? '1'}
              onChange={(event) => setCounts({ ...counts, [lot.id]: event.target.value })}
            />
          </Field>
        ))}
        <Field label="Formato de impressão" htmlFor="lot-label-layout">
          <Select
            id="lot-label-layout"
            value={layout}
            onChange={(event) => setLayout(parseLabelLayout(event.target.value))}
          >
            <option value="sheet">Folha A4</option>
            <option value="roll">Bobina horizontal — 2 colunas de 50 × 30 mm</option>
            <option value="roll-rotated">Bobina girada 90° — 2 etiquetas de 50 × 30 mm</option>
          </Select>
        </Field>
        <Button type="submit" disabled={!valid}>
          <Printer /> Imprimir
        </Button>
        <LabelQueue jobs={selectedJobs} layout={layout} valid={valid} />
      </form>
    </DialogContent>
  );
}

export function LotsPage() {
  const { can } = useAuth();
  const [params] = useSearchParams();
  const productId = params.get('productId') ?? undefined;
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<StockLotDTO[]>([]);
  const [receiving, setReceiving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const query = useQuery({
    queryKey: ['lots', productId, page, search.trim()],
    queryFn: () =>
      api<Paginated<StockLotDTO>>('/stock/lots', { query: { productId, page, q: search.trim() } }),
  });
  return (
    <>
      <PageHeader
        title="Lotes"
        actions={
          <>
            {productId && (
              <Button variant="ghost" asChild>
                <Link to="/lotes">Todos os lotes</Link>
              </Button>
            )}
            <Button variant="outline" disabled={!selected.length} onClick={() => setPrinting(true)}>
              <Printer /> Etiquetas ({selected.length})
            </Button>
            {can('stock:entry') && (
              <Button onClick={() => setReceiving(true)}>
                <Plus /> Receber entrega
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 max-w-md">
        <Input
          aria-label="Buscar lotes"
          placeholder="Produto, SKU ou código do lote"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
      </div>
      <ErrorNotice error={query.error} />
      <Card>
        <Table>
          <thead>
            <tr>
              <Th />
              <Th>Lote</Th>
              <Th>Produto</Th>
              <Th>Recebido</Th>
              <Th>Saldo</Th>
              <Th>Custo unitário</Th>
              <Th>Frete</Th>
              <Th>Custo total</Th>
            </tr>
          </thead>
          <tbody>
            {query.isLoading && (
              <tr>
                <Td colSpan={8}>Carregando lotes…</Td>
              </tr>
            )}
            {query.data?.items.length === 0 && (
              <tr>
                <Td colSpan={8}>Nenhum lote encontrado.</Td>
              </tr>
            )}
            {query.data?.items.map((lot) => (
              <tr key={lot.id}>
                <Td>
                  <input
                    type="checkbox"
                    aria-label={`Selecionar lote ${lot.code}`}
                    checked={selected.some((item) => item.id === lot.id)}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked
                          ? [...selected, lot]
                          : selected.filter((item) => item.id !== lot.id),
                      )
                    }
                  />
                </Td>
                <Td>
                  <div className="font-medium">{lot.code}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatDateTime(lot.receivedAt)}
                  </div>
                  {lot.note && <div className="text-xs text-muted-foreground">{lot.note}</div>}
                </Td>
                <Td>
                  <Link to={`/produtos/${lot.productId}`} className="hover:underline">
                    {lot.productName}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {[lot.sku, lot.color, lot.size].filter(Boolean).join(' · ')}
                  </div>
                </Td>
                <Td>{lot.receivedQuantity}</Td>
                <Td>
                  <Badge variant={lot.balance < 0 ? 'destructive' : 'secondary'}>
                    {lot.balance}
                  </Badge>
                </Td>
                <Td>{formatBRL(lot.unitCostCents)}</Td>
                <Td>{formatBRL(lot.freightCents)}</Td>
                <Td>{formatBRL(lot.totalCostCents)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      {query.data && query.data.total > query.data.pageSize && (
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Anterior
          </Button>
          <Button
            variant="outline"
            disabled={page * query.data.pageSize >= query.data.total}
            onClick={() => setPage(page + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
      <Dialog open={receiving} onOpenChange={setReceiving}>
        {receiving && <DeliveryDialog productId={productId} close={() => setReceiving(false)} />}
      </Dialog>
      <Dialog open={printing} onOpenChange={setPrinting}>
        {printing && <LotLabelsDialog items={selected} />}
      </Dialog>
    </>
  );
}
