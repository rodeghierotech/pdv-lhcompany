import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import type { CardFeeRates, DiscountLimitDTO } from '@pdv/shared';
import { ErrorNotice, PageHeader } from '@/components/shared';
import { LoadingSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/display';
import { Field, Input } from '@/components/ui/form';
import { api } from '@/lib/api';

const ROLE_LABEL: Record<string, string> = {
  admin: 'Administrador',
  gerente: 'Gerente',
  vendedor: 'Vendedor',
};

function LimitRow({ item }: { item: DiscountLimitDTO }) {
  const queryClient = useQueryClient();
  const current = String(item.maxDiscountBp / 100).replace('.', ',');
  const [text, setText] = useState(current);
  const [editing, setEditing] = useState(false);
  const role = ROLE_LABEL[item.role] ?? item.role;
  const pct = Number(text.replace(',', '.'));
  const valid = text.trim() !== '' && Number.isFinite(pct) && pct >= 0 && pct <= 100;
  const save = useMutation({
    mutationFn: () =>
      api(`/settings/discount-limits/${item.role}`, {
        method: 'PUT',
        body: { maxDiscountBp: Math.round(pct * 100) },
      }),
    onSuccess: () => {
      setEditing(false);
      toast.success('Limite salvo');
      void queryClient.invalidateQueries({ queryKey: ['discount-limits'] });
    },
  });
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div>
        <p className="text-sm font-medium">{role}</p>
        <p className="text-sm text-muted-foreground tabular-nums">{current}%</p>
      </div>
      <Dialog
        open={editing}
        onOpenChange={(next) => {
          if (save.isPending) return;
          if (next) {
            setText(current);
            save.reset();
          }
          setEditing(next);
        }}
      >
        <DialogTrigger asChild>
          <Button size="sm" variant="outline" aria-label={`Editar limite de ${role}`}>
            Editar
          </Button>
        </DialogTrigger>
        <DialogContent title={`Limite de desconto · ${role}`} closeDisabled={save.isPending}>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (valid && !save.isPending && Math.round(pct * 100) !== item.maxDiscountBp)
                save.mutate();
            }}
          >
            <Field label="Desconto máximo (%)" htmlFor={`limit-${item.role}`}>
              <Input
                id={`limit-${item.role}`}
                inputMode="decimal"
                value={text}
                onChange={(e) => setText(e.target.value)}
                autoFocus
              />
            </Field>
            <ErrorNotice error={save.error} />
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="ghost" disabled={save.isPending}>
                  Cancelar
                </Button>
              </DialogClose>
              <Button
                type="submit"
                disabled={!valid || save.isPending || Math.round(pct * 100) === item.maxDiscountBp}
              >
                Salvar
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </li>
  );
}

export function SettingsPage() {
  const { data, error, isLoading } = useQuery({
    queryKey: ['discount-limits'],
    queryFn: () => api<{ items: DiscountLimitDTO[] }>('/settings/discount-limits'),
  });
  return (
    <>
      <PageHeader title="Configurações" />
      <CardFeeSettings />
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Desconto máximo por perfil</CardTitle>
          <p className="text-sm text-muted-foreground">0% impede o perfil de conceder desconto.</p>
        </CardHeader>
        <CardContent>
          <ErrorNotice error={error} />
          {isLoading && <LoadingSkeleton label="Carregando limites de desconto" />}
          <ul className="divide-y">
            {data?.items.map((i) => (
              <LimitRow key={i.role} item={i} />
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}

function parseFee(value: string): number | null | undefined {
  const text = value.trim();
  if (text === '') return null;
  if (!/^\d{1,3}([,.]\d{1,2})?$/.test(text)) return undefined;
  const percent = Number(text.replace(',', '.'));
  return percent <= 100 ? Math.round(percent * 100) : undefined;
}

function CardFeeSettings() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['card-fees'],
    queryFn: () => api<{ rates: CardFeeRates }>('/settings/card-fees'),
  });
  const current = query.data?.rates;
  const [draft, setDraft] = useState<{ debit: string; credit: string } | null>(null);
  const rateText = (bp: number | null | undefined) =>
    bp == null ? '' : String(bp / 100).replace('.', ',');
  const value = draft ?? { debit: rateText(current?.debitBp), credit: rateText(current?.creditBp) };
  const debitBp = parseFee(value.debit);
  const creditBp = parseFee(value.credit);
  const valid = debitBp !== undefined && creditBp !== undefined;
  const changed = debitBp !== current?.debitBp || creditBp !== current?.creditBp;
  const save = useMutation({
    mutationFn: (rates: CardFeeRates) =>
      api<{ rates: CardFeeRates }>('/settings/card-fees', { method: 'PUT', body: rates }),
    onSuccess: (data) => {
      queryClient.setQueryData(['card-fees'], data);
      void queryClient.invalidateQueries({ queryKey: ['card-fees'] });
      setDraft(null);
      toast.success('Taxas de cartão salvas');
    },
  });
  return (
    <Card className="mb-4 max-w-xl">
      <CardHeader>
        <CardTitle>Taxas de cartão</CardTitle>
        <p className="text-sm text-muted-foreground">
          A taxa é acrescentada à parte da venda paga no cartão. Deixe o campo em branco para não
          cobrar.
        </p>
      </CardHeader>
      <CardContent>
        <ErrorNotice error={query.error} />
        {query.isLoading && <LoadingSkeleton label="Carregando taxas de cartão" />}
        {current && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (valid && changed && !save.isPending) save.mutate({ debitBp, creditBp });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Débito (%)"
                htmlFor="fee-debit"
                error={
                  debitBp === undefined
                    ? 'Use um valor de 0 a 100 com até duas casas decimais'
                    : undefined
                }
              >
                <Input
                  id="fee-debit"
                  inputMode="decimal"
                  value={value.debit}
                  onChange={(event) => setDraft({ ...value, debit: event.target.value })}
                />
              </Field>
              <Field
                label="Crédito (%)"
                htmlFor="fee-credit"
                error={
                  creditBp === undefined
                    ? 'Use um valor de 0 a 100 com até duas casas decimais'
                    : undefined
                }
              >
                <Input
                  id="fee-credit"
                  inputMode="decimal"
                  value={value.credit}
                  onChange={(event) => setDraft({ ...value, credit: event.target.value })}
                />
              </Field>
            </div>
            <ErrorNotice error={save.error} />
            <Button type="submit" disabled={!valid || !changed || save.isPending}>
              Salvar taxas
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
