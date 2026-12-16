import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { toast } from 'sonner';
import type { ProductDTO, VariantDTO } from '@pdv/shared';
import { ErrorNotice } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { api } from '@/lib/api';
import { encodeBarcode } from '@/lib/barcode';
import { parseLabelLayout, printLabels } from '@/lib/printLabels';
import type { LabelLayout } from '@/lib/printLabels';

const MAX_COPIES = 100;
const MAX_BATCH = 500;

export function ProductLabelsDialog({
  product,
  variantId,
  canWrite,
  onOpenChange,
}: {
  product: ProductDTO;
  variantId?: string;
  canWrite: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [chosenLayout, setChosenLayout] = useState<LabelLayout | null>(null);
  const variants = product.variants.filter((variant) => !variantId || variant.id === variantId);
  const generate = useMutation({
    mutationFn: (id: string) =>
      api<{ variant: VariantDTO }>(`/variants/${id}/barcode`, { method: 'POST' }),
    onSuccess: ({ variant }) => {
      queryClient.setQueryData<{ product: ProductDTO }>(
        ['product', product.id],
        (previous) =>
          previous && {
            product: {
              ...previous.product,
              variants: previous.product.variants.map((item) =>
                item.id === variant.id ? variant : item,
              ),
            },
          },
      );
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['pos-search'] });
    },
  });
  const rows = variants.map((variant) => {
    const printable = !!variant.barcode && encodeBarcode(variant.barcode) !== null;
    const count = printable ? (counts[variant.id] ?? (variantId ? '1' : '0')) : '0';
    const detail = [variant.color, variant.size].filter(Boolean).join(' · ') || variant.sku;
    return { variant, printable, count, detail };
  });
  const total = rows.reduce((sum, row) => sum + Number(row.count), 0);
  const layout = chosenLayout ?? (total > 1 ? 'sheet' : 'roll');
  const valid = rows.every(
    ({ count }) =>
      Number.isInteger(Number(count)) && Number(count) >= 0 && Number(count) <= MAX_COPIES,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || total < 1 || total > MAX_BATCH || generate.isPending) return;
    printLabels(
      rows.flatMap(({ variant, printable, count, detail }) =>
        printable && variant.barcode && Number(count) > 0
          ? [
              {
                product: product.name,
                detail,
                priceCents: variant.priceCents,
                barcode: variant.barcode,
                copies: Number(count),
              },
            ]
          : [],
      ),
      layout,
      () => toast.error('Não foi possível abrir a impressão de etiquetas'),
    );
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        title={variantId ? 'Imprimir etiqueta' : 'Imprimir etiquetas'}
        description="As etiquetas incluem o preço atual de venda. Cada cópia ocupa um adesivo."
      >
        <form className="space-y-4" onSubmit={submit}>
          <div className="divide-y rounded-md border">
            {rows.map(({ variant, printable, count, detail }) => (
              <div
                key={variant.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    {variant.sku} · {detail === variant.sku ? product.name : detail}
                  </div>
                  <div className="break-all text-xs text-muted-foreground">
                    {variant.barcode ?? 'Sem código de barras'}
                    {variant.barcode && !printable && ' · caracteres incompatíveis com Code 128'}
                  </div>
                </div>
                {printable ? (
                  <label className="flex items-center gap-2 text-sm">
                    Cópias
                    <Input
                      aria-label={`Cópias de ${variant.sku}`}
                      className="w-20"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={MAX_COPIES}
                      step={1}
                      value={count}
                      onChange={(event) =>
                        setCounts({ ...counts, [variant.id]: event.target.value })
                      }
                    />
                  </label>
                ) : (
                  !variant.barcode &&
                  canWrite && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={generate.isPending}
                      onClick={() => generate.mutate(variant.id)}
                    >
                      {generate.isPending && generate.variables === variant.id
                        ? 'Gerando…'
                        : 'Gerar código'}
                    </Button>
                  )
                )}
              </div>
            ))}
          </div>
          <Field label="Formato de impressão" htmlFor="label-layout">
            <Select
              id="label-layout"
              value={layout}
              onChange={(event) => setChosenLayout(parseLabelLayout(event.target.value))}
            >
              <option value="sheet">Folha A4 — até 24 etiquetas por folha</option>
              <option value="roll">Bobina horizontal — 2 colunas de 50 × 30 mm</option>
              <option value="roll-rotated">Bobina girada 90° — 2 etiquetas de 50 × 30 mm</option>
            </Select>
          </Field>
          <ErrorNotice error={generate.error} />
          {total > MAX_BATCH && (
            <p role="alert" className="text-sm text-destructive">
              O lote aceita até {MAX_BATCH} etiquetas.
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {total} {total === 1 ? 'etiqueta' : 'etiquetas'}
            </span>
            <Button
              type="submit"
              disabled={!valid || total < 1 || total > MAX_BATCH || generate.isPending}
            >
              <Printer /> Imprimir
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
