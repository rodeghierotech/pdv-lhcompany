import { useMutation, useQueryClient } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { parseBRLToCents } from '@pdv/shared';
import { invalidateCash, SessionPanel } from '@/components/CashSessionView';
import { RecurringExpenses } from '@/components/RecurringExpenses';
import { ErrorNotice, PageHeader } from '@/components/shared';
import { LoadingSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/display';
import { Field, Input } from '@/components/ui/form';
import { useAuth } from '@/hooks/useAuth';
import { useCashSession } from '@/hooks/useCashSession';
import { api } from '@/lib/api';
import { newIdempotencyKey } from '@/lib/utils';

function OpenCashForm() {
  const queryClient = useQueryClient();
  const [opening, setOpening] = useState('');
  const [openingDialog, setOpeningDialog] = useState(false);
  const key = useRef(newIdempotencyKey());
  const cents = opening.trim() === '' ? null : parseBRLToCents(opening);
  const open = useMutation({
    mutationFn: () =>
      api('/cash/open', {
        method: 'POST',
        body: { idempotencyKey: key.current, openingCents: cents },
      }),
    onSuccess: () => {
      setOpeningDialog(false);
      toast.success('Caixa aberto');
      invalidateCash(queryClient);
    },
  });
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Caixa fechado</CardTitle>
        <p className="text-sm text-muted-foreground">
          Abra o caixa para registrar vendas e recebimentos.
        </p>
      </CardHeader>
      <CardContent>
        <Dialog
          open={openingDialog}
          onOpenChange={(next) => {
            if (open.isPending) return;
            if (next) {
              setOpening('');
              open.reset();
            }
            setOpeningDialog(next);
          }}
        >
          <DialogTrigger asChild>
            <Button>Abrir caixa</Button>
          </DialogTrigger>
          <DialogContent
            title="Abrir caixa"
            description="Informe quanto dinheiro está na gaveta agora."
            closeDisabled={open.isPending}
          >
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (cents !== null && !open.isPending) open.mutate();
              }}
            >
              <Field label="Valor inicial (R$) *" htmlFor="opening">
                <Input
                  id="opening"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={opening}
                  onChange={(e) => setOpening(e.target.value)}
                  autoFocus
                />
              </Field>
              <ErrorNotice error={open.error} />
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="ghost" disabled={open.isPending}>
                    Cancelar
                  </Button>
                </DialogClose>
                <Button type="submit" disabled={cents === null || open.isPending}>
                  {open.isPending ? 'Abrindo…' : 'Confirmar abertura'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

export function CashPage() {
  const { can } = useAuth();
  const { data, error, isLoading } = useCashSession();
  return (
    <>
      <PageHeader
        title="Caixa"
        actions={
          can('cash:read') && (
            <Button variant="outline" asChild>
              <Link to="/caixa/historico">
                <History /> Histórico
              </Link>
            </Button>
          )
        }
      />
      <ErrorNotice error={error} />
      {isLoading ? (
        <LoadingSkeleton layout="cards" label="Carregando caixa" />
      ) : data?.session ? (
        <SessionPanel sessionId={data.session.id} live />
      ) : can('cash:open') ? (
        <OpenCashForm />
      ) : (
        <p className="text-muted-foreground">Sem permissão para abrir caixa.</p>
      )}
      {can('cash:movement') && <RecurringExpenses cashOpen={Boolean(data?.session)} />}
    </>
  );
}
