import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import type { DiscountLimitDTO } from '@pdv/shared';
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
