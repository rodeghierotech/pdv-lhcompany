import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { formatBRL, parseBRLToCents, PAYMENT_METHOD_LABEL } from '@pdv/shared';
import type { PaymentMethod, RecurringExpenseDTO, RecurringExpensesDTO } from '@pdv/shared';
import { ExpensePaymentField, invalidateCash } from '@/components/CashSessionView';
import { ErrorNotice } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  Td,
  Th,
} from '@/components/ui/display';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { api } from '@/lib/api';
import { formatDateOnly, newIdempotencyKey } from '@/lib/utils';

const endpoint = '/cash/recurring-expenses';

function NewExpenseDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const key = useRef(newIdempotencyKey());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState('');
  const cents = parseBRLToCents(amount);
  const dueDay = Number(day);
  const valid =
    description.trim().length >= 3 &&
    cents !== null &&
    cents > 0 &&
    Number.isInteger(dueDay) &&
    dueDay >= 1 &&
    dueDay <= 31;
  const save = useMutation({
    mutationFn: () =>
      api(endpoint, {
        method: 'POST',
        body: {
          idempotencyKey: key.current,
          description: description.trim(),
          amountCents: cents,
          dueDay,
        },
      }),
    onSuccess: () => {
      toast.success('Despesa mensal cadastrada');
      invalidateCash(queryClient);
      onClose();
    },
  });

  return (
    <DialogContent
      title="Nova despesa mensal"
      closeDisabled={save.isPending}
      description="O primeiro vencimento é neste mês. Em meses mais curtos, vale o último dia."
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !save.isPending) save.mutate();
        }}
      >
        <Field label="Descrição" htmlFor="monthly-expense-description">
          <Input
            id="monthly-expense-description"
            placeholder="Aluguel"
            maxLength={200}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            autoFocus
          />
        </Field>
        <Field label="Valor mensal (R$)" htmlFor="monthly-expense-amount">
          <Input
            id="monthly-expense-amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>
        <Field label="Dia do vencimento" htmlFor="monthly-expense-day">
          <Input
            id="monthly-expense-day"
            type="number"
            min={1}
            max={31}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
        </Field>
        <ErrorNotice error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={save.isPending} onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={!valid || save.isPending}>
            Cadastrar
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

function PayExpenseDialog({
  expense,
  month,
  onClose,
}: {
  expense: RecurringExpenseDTO;
  month: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const key = useRef(newIdempotencyKey());
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const save = useMutation({
    mutationFn: () =>
      api(`${endpoint}/${expense.id}/pay`, {
        method: 'POST',
        body: { idempotencyKey: key.current, month, paymentMethod: method },
      }),
    onSuccess: () => {
      toast.success('Pagamento registrado');
      invalidateCash(queryClient);
      onClose();
    },
  });

  return (
    <DialogContent
      title="Registrar pagamento"
      closeDisabled={save.isPending}
      description={`${expense.description} · ${formatBRL(expense.amountCents)} · vence em ${formatDateOnly(expense.dueDate)}`}
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (method && !save.isPending) save.mutate();
        }}
      >
        <ExpensePaymentField value={method} onChange={setMethod} />
        <ErrorNotice error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={save.isPending} onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" disabled={!method || save.isPending}>
            Confirmar pagamento
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

export function RecurringExpenses({ cashOpen }: { cashOpen: boolean }) {
  const [month, setMonth] = useState('');
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<{ expense: RecurringExpenseDTO; month: string } | null>(
    null,
  );
  const query = useQuery({
    queryKey: ['cash', 'recurring-expenses', month],
    queryFn: () => api<RecurringExpensesDTO>(endpoint, { query: { month: month || undefined } }),
  });
  const { data } = query;

  return (
    <Card className="mt-4">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle>Despesas mensais</CardTitle>
        <Button variant="outline" onClick={() => setCreating(true)}>
          Nova despesa mensal
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="max-w-44">
          <Field label="Mês de referência" htmlFor="expense-month">
            <Input
              id="expense-month"
              type="month"
              value={month || data?.month || ''}
              max={data?.currentMonth}
              onChange={(event) => setMonth(event.target.value)}
            />
          </Field>
        </div>
        <ErrorNotice error={query.error} />
        {query.isLoading && <p role="status">Carregando despesas mensais…</p>}
        {data && data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhuma despesa mensal neste mês.</p>
        )}
        {data && data.items.length > 0 && (
          <>
            {!cashOpen && data.items.some((item) => !item.paymentMethod) && (
              <p className="text-sm text-muted-foreground">
                Abra o caixa para registrar pagamentos.
              </p>
            )}
            <Table>
              <thead>
                <tr>
                  <Th>Despesa</Th>
                  <Th>Vencimento</Th>
                  <Th>Valor</Th>
                  <Th>Situação</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <Td>{item.description}</Td>
                    <Td>{formatDateOnly(item.dueDate)}</Td>
                    <Td>{formatBRL(item.amountCents)}</Td>
                    <Td>
                      {item.paymentMethod ? (
                        <Badge variant="success">
                          Paga · {PAYMENT_METHOD_LABEL[item.paymentMethod]}
                        </Badge>
                      ) : (
                        <Badge variant="secondary">Pendente</Badge>
                      )}
                    </Td>
                    <Td>
                      {!item.paymentMethod && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!cashOpen || data.month > data.currentMonth}
                          aria-label={`Registrar pagamento de ${item.description}`}
                          onClick={() => setPaying({ expense: item, month: data.month })}
                        >
                          Registrar
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
      </CardContent>
      <Dialog open={creating} onOpenChange={setCreating}>
        {creating && (
          <NewExpenseDialog
            onClose={() => {
              setCreating(false);
              setMonth('');
            }}
          />
        )}
      </Dialog>
      <Dialog open={paying !== null} onOpenChange={(open) => !open && setPaying(null)}>
        {paying && <PayExpenseDialog {...paying} onClose={() => setPaying(null)} />}
      </Dialog>
    </Card>
  );
}
