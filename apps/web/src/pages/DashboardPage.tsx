import { useQuery } from '@tanstack/react-query';
import { Cake, Download } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { formatBRL, PAYMENT_METHOD_LABEL } from '@pdv/shared';
import type {
  CustomerDTO,
  DailyPointDTO,
  RecentMovementDTO,
  ReportSummaryDTO,
  SellerReportDTO,
  TopProductDTO,
} from '@pdv/shared';
import { DailyChart } from '@/components/DailyChart';
import { LEDGER_LABEL } from '@/components/CashSessionView';
import { ErrorNotice, PageHeader } from '@/components/shared';
import { LoadingSkeleton, TableSkeleton } from '@/components/ui/skeleton';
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
import { Input } from '@/components/ui/form';
import { api, apiDownload } from '@/lib/api';
import { describeApiError } from '@/lib/errors';
import { PERIOD_LABEL, presetRange } from '@/lib/periods';
import type { PeriodPreset } from '@/lib/periods';
import { formatDateOnly, formatDateTime } from '@/lib/utils';

const CHANNELS = [
  { value: 'all', label: 'Todos os canais' },
  { value: 'pdv', label: 'PDV físico' },
  { value: 'online', label: 'Nuvemshop' },
] as const;
type Channel = (typeof CHANNELS)[number]['value'];
const ORDER_STATUS_LABEL = {
  paid: 'Pago',
  pending: 'Pagamento não confirmado',
  cancelled: 'Cancelado',
  refunded: 'Estornado ou reembolsado',
  partially_refunded: 'Reembolso parcial',
};

function Kpi({
  label,
  value,
  sub,
  testId,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  testId?: string;
  tone?: 'warning' | 'destructive';
}) {
  return (
    <Card>
      <CardContent className="pt-4 sm:pt-5">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p
          className={`text-2xl font-semibold tabular-nums ${tone === 'destructive' ? 'text-destructive' : tone === 'warning' ? 'text-warning' : ''}`}
          data-testid={testId}
        >
          {value}
        </p>
        {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}

function OnlineOverview({ online }: { online: ReportSummaryDTO['online'] }) {
  return (
    <section aria-labelledby="online-report-title" className="space-y-4">
      <div>
        <h2 id="online-report-title" className="text-lg font-semibold">
          Nuvemshop
        </h2>
        <p className="text-sm text-muted-foreground">
          Faturamento baseado nos pedidos pagos sincronizados, pela data do pagamento.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 [&>*]:min-w-0">
        <Kpi
          label="Faturamento online"
          value={formatBRL(online.salesCents)}
          testId="kpi-online-sales"
        />
        <Kpi label="Pedidos pagos" value={String(online.paidCount)} testId="kpi-online-count" />
        <Kpi label="Ticket médio online" value={formatBRL(online.ticketAverageCents)} />
        <Kpi
          label="Pedidos fora do faturamento"
          value={String(online.pendingCount + online.cancelledCount + online.refundedCount)}
          sub={`${online.pendingCount} sem pagamento confirmado · ${online.cancelledCount} cancelado(s) · ${online.refundedCount} com estorno ou reembolso`}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        O total online exclui pedidos cancelados e pedidos com estorno ou reembolso, inclusive
        parcial. Taxas, repasses e valores reembolsados não estão disponíveis neste relatório.
      </p>
      {(online.missingTotalCount > 0 || online.missingPaymentDateCount > 0) && (
        <p className="text-sm text-warning">
          {online.missingTotalCount} pedido(s) pago(s) sem total e {online.missingPaymentDateCount}{' '}
          sem data de pagamento. O faturamento usa apenas pedidos com data e valor informados.
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Faturamento online por dia</CardTitle>
        </CardHeader>
        <CardContent>
          <DailyChart
            showReceipts={false}
            salesLabel="Pedidos pagos"
            items={online.daily.map((point) => ({
              date: point.date,
              grossCents: point.salesCents,
              salesCount: point.paidCount,
              adjustmentsCents: 0,
              receivedNetCents: 0,
            }))}
          />
        </CardContent>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <CardTitle>Produtos mais vendidos online</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <thead>
                <tr>
                  <Th>Produto</Th>
                  <Th className="text-right">Quantidade</Th>
                </tr>
              </thead>
              <tbody>
                {online.topItems.map((item) => (
                  <tr key={item.key}>
                    <Td>
                      {item.productName ??
                        item.sku ??
                        `Variante online #${item.key.split(':').at(-1)}`}
                      {item.productName && item.sku && (
                        <span className="block text-xs text-muted-foreground">{item.sku}</span>
                      )}
                    </Td>
                    <Td className="text-right">{item.quantity}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {online.topItems.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                Sem produtos vendidos no período.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Pedidos online recentes</CardTitle>
          </CardHeader>
          <CardContent>
            {online.recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sem pedidos sincronizados no período.</p>
            ) : (
              <ul className="divide-y text-sm">
                {online.recent.map((order) => (
                  <li
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div className="min-w-0">
                      <p className="wrap-break-word font-medium">Pedido #{order.number}</p>
                      <p className="text-xs text-muted-foreground">{formatDateTime(order.at)}</p>
                    </div>
                    <Badge variant={order.status === 'paid' ? 'success' : 'secondary'}>
                      {ORDER_STATUS_LABEL[order.status]}
                    </Badge>
                    <span className="tabular-nums">
                      {order.totalCents === null
                        ? 'Valor indisponível'
                        : formatBRL(order.totalCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

export function DashboardPage() {
  const [channel, setChannel] = useState<Channel>('all');
  const showPdv = channel !== 'online';
  const [preset, setPreset] = useState<PeriodPreset | 'custom'>('hoje');
  const [range, setRange] = useState(() => presetRange('hoje'));
  const valid = range.from !== '' && range.to !== '' && range.from <= range.to;
  const query = valid ? range : null;

  const birthdays = useQuery({
    queryKey: ['customers', 'birthdays', 'today'],
    queryFn: () => api<{ items: Pick<CustomerDTO, 'id' | 'name'>[] }>('/customers/birthdays/today'),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  const summary = useQuery({
    queryKey: ['reports', 'summary', query],
    queryFn: () => api<{ summary: ReportSummaryDTO }>('/reports/summary', { query: query! }),
    enabled: !!query,
  });
  const daily = useQuery({
    queryKey: ['reports', 'daily', query],
    queryFn: () => api<{ items: DailyPointDTO[] }>('/reports/daily', { query: query! }),
    enabled: !!query && showPdv,
  });
  const top = useQuery({
    queryKey: ['reports', 'top', query],
    queryFn: () =>
      api<{ items: TopProductDTO[] }>('/reports/top-products', { query: { ...query!, limit: 10 } }),
    enabled: !!query && showPdv,
  });
  const sellers = useQuery({
    queryKey: ['reports', 'sellers', query],
    queryFn: () => api<{ items: SellerReportDTO[] }>('/reports/sellers', { query: query! }),
    enabled: !!query && showPdv,
  });
  const recent = useQuery({
    queryKey: ['reports', 'recent'],
    queryFn: () => api<{ items: RecentMovementDTO[] }>('/reports/recent'),
    enabled: showPdv,
    refetchInterval: 30_000,
  });

  const s = summary.data?.summary;
  const combined = channel === 'all' && s?.online ? s.combinedSales : undefined;
  const choose = (p: PeriodPreset) => {
    setPreset(p);
    setRange(presetRange(p));
  };
  const exportCsv = async (kind: 'sales' | 'payments') => {
    if (!query) return;
    try {
      await apiDownload(`/reports/${kind}.csv`, query, `${kind}.csv`);
    } catch (err) {
      toast.error(describeApiError(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Painel"
        actions={
          showPdv && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={!query}
                onClick={() => void exportCsv('sales')}
              >
                <Download /> Vendas (CSV)
                {channel === 'all' && <span className="text-xs">· PDV</span>}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!query}
                onClick={() => void exportCsv('payments')}
              >
                <Download /> Pagamentos (CSV)
                {channel === 'all' && <span className="text-xs">· PDV</span>}
              </Button>
            </>
          )
        }
      />

      {!!birthdays.data?.items.length && (
        <section
          aria-labelledby="today-birthdays"
          className="mb-4 rounded-md border bg-muted/40 px-4 py-3 text-sm"
        >
          <h2 id="today-birthdays" className="flex items-center gap-2 font-semibold">
            <Cake className="size-4" aria-hidden="true" /> Aniversariantes de hoje
          </h2>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            {birthdays.data.items.map((customer) => (
              <li key={customer.id}>
                <Link to={`/clientes/${customer.id}`} className="underline underline-offset-2">
                  {customer.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div role="group" aria-label="Canal de venda" className="mb-4 flex flex-wrap gap-2">
        {CHANNELS.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={channel === value ? 'default' : 'outline'}
            aria-pressed={channel === value}
            onClick={() => setChannel(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap items-end gap-2">
        {(Object.keys(PERIOD_LABEL) as PeriodPreset[]).map((p) => (
          <Button
            key={p}
            size="sm"
            variant={preset === p ? 'default' : 'outline'}
            onClick={() => choose(p)}
          >
            {PERIOD_LABEL[p]}
          </Button>
        ))}
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <Input
            aria-label="De"
            type="date"
            className="h-9 min-w-0 flex-1 sm:w-40 sm:flex-none"
            value={range.from}
            onChange={(e) => {
              setPreset('custom');
              setRange({ ...range, from: e.target.value });
            }}
          />
          <Input
            aria-label="Até"
            type="date"
            className="h-9 min-w-0 flex-1 sm:w-40 sm:flex-none"
            value={range.to}
            onChange={(e) => {
              setPreset('custom');
              setRange({ ...range, to: e.target.value });
            }}
          />
        </div>
      </div>
      {!valid && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          Período inválido: o fim deve ser igual ou posterior ao início.
        </p>
      )}
      <ErrorNotice
        error={summary.error ?? (showPdv ? (daily.error ?? top.error ?? sellers.error) : null)}
      />

      {summary.isLoading && <LoadingSkeleton layout="cards" label="Carregando painel" />}
      {s && showPdv && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 [&>*]:min-w-0">
            <Kpi
              testId="kpi-net-sales"
              label={combined ? 'Faturamento da loja' : 'Faturamento líquido do PDV'}
              value={formatBRL(combined?.netCents ?? s.sales.netCents)}
              sub={
                combined
                  ? `PDV ${formatBRL(s.sales.netCents)} · Nuvemshop ${formatBRL(s.online.salesCents)}`
                  : `Bruto ${formatBRL(s.sales.grossCents)} − cancel. ${formatBRL(s.sales.cancelledCents)} − devol. ${formatBRL(s.sales.returnsCents)}`
              }
            />
            <Kpi
              testId="kpi-received"
              label="Recebido no PDV (líquido)"
              value={formatBRL(s.receipts.netCents)}
              sub={`Vendas ${formatBRL(s.receipts.salesCents)} · fiado ${formatBRL(s.receipts.debtCents)} · estornos −${formatBRL(s.receipts.refundedCents)}`}
            />
            <Kpi
              testId="kpi-count"
              label="Vendas · ticket médio"
              value={
                combined
                  ? `${combined.count} · ${formatBRL(combined.ticketAverageCents)}`
                  : `${s.sales.validCount} · ${formatBRL(s.sales.ticketAverageCents)}`
              }
              sub={
                combined
                  ? `${s.sales.validCount} no PDV · ${s.online.paidCount} na Nuvemshop`
                  : `${s.sales.count - s.sales.validCount} cancelada(s) · desconto ${formatBRL(s.sales.discountCents)}`
              }
            />
            <Kpi
              testId="kpi-open-debts"
              label="Em aberto (fiado)"
              value={formatBRL(s.openDebts.totalCents)}
              tone={s.openDebts.overdueCents > 0 ? 'warning' : undefined}
              sub={`${s.openDebts.customersCount} cliente(s) · vencido ${formatBRL(s.openDebts.overdueCents)}`}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            O faturamento do PDV inclui vendas a prazo. O recebido no PDV inclui pagamentos de
            vendas e de fiado, descontados os estornos.
          </p>

          <Card>
            <CardHeader>
              <CardTitle>PDV físico por dia</CardTitle>
            </CardHeader>
            <CardContent>
              {daily.isLoading && <LoadingSkeleton label="Carregando gráfico" />}
              {daily.data && <DailyChart items={daily.data.items} />}
            </CardContent>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
            <Card>
              <CardHeader>
                <CardTitle>Recebimentos do PDV por forma de pagamento</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <thead>
                    <tr>
                      <Th>Forma</Th>
                      <Th className="text-right">Recebido</Th>
                      <Th className="text-right">Estornado</Th>
                      <Th className="text-right">Líquido</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.receipts.byMethod.map((m) => (
                      <tr key={m.method}>
                        <Td>{PAYMENT_METHOD_LABEL[m.method]}</Td>
                        <Td className="text-right tabular-nums">{formatBRL(m.receivedCents)}</Td>
                        <Td className="text-right tabular-nums">{formatBRL(m.refundedCents)}</Td>
                        <Td className="text-right tabular-nums">{formatBRL(m.netCents)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Despesas</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="mb-2 text-2xl font-semibold tabular-nums" data-testid="kpi-expenses">
                  {formatBRL(s.expenses.netCents)}
                </p>
                {s.expenses.byCategory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sem despesas no período.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {s.expenses.byCategory.map((c) => (
                      <li key={c.category} className="flex justify-between py-1.5">
                        <span>{c.category}</span>
                        <span className="tabular-nums">{formatBRL(c.netCents)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {s.expenses.reversedCents > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Já descontados {formatBRL(s.expenses.reversedCents)} de despesas estornadas.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Produtos mais vendidos no PDV</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <thead>
                    <tr>
                      <Th>Produto</Th>
                      <Th className="text-right">Qtd</Th>
                      <Th className="text-right">Receita</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.isLoading && <TableSkeleton columns={3} />}
                    {top.data?.items.map((p) => (
                      <tr key={p.variantId}>
                        <Td>
                          {p.productName}
                          <span className="block text-xs text-muted-foreground">
                            {[p.sku, p.size, p.color].filter(Boolean).join(' · ')}
                          </span>
                        </Td>
                        <Td className="text-right tabular-nums">{p.quantity}</Td>
                        <Td className="text-right tabular-nums">{formatBRL(p.revenueCents)}</Td>
                      </tr>
                    ))}
                    {top.data?.items.length === 0 && (
                      <tr>
                        <Td colSpan={3} className="py-6 text-center text-muted-foreground">
                          Sem vendas no período.
                        </Td>
                      </tr>
                    )}
                  </tbody>
                </Table>
                <p className="mt-2 text-xs text-muted-foreground">
                  Quantidades já descontam devoluções; vendas canceladas não contam.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Vendedores</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <thead>
                    <tr>
                      <Th>Vendedor</Th>
                      <Th className="text-right">Vendas</Th>
                      <Th className="text-right">Total</Th>
                      <Th className="text-right">Ticket</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {sellers.isLoading && <TableSkeleton columns={4} />}
                    {sellers.data?.items.map((x) => (
                      <tr key={x.sellerId}>
                        <Td>{x.sellerName}</Td>
                        <Td className="text-right tabular-nums">{x.salesCount}</Td>
                        <Td className="text-right tabular-nums">{formatBRL(x.salesCents)}</Td>
                        <Td className="text-right tabular-nums">
                          {formatBRL(x.ticketAverageCents)}
                        </Td>
                      </tr>
                    ))}
                    {sellers.data?.items.length === 0 && (
                      <tr>
                        <Td colSpan={4} className="py-6 text-center text-muted-foreground">
                          Sem vendas no período.
                        </Td>
                      </tr>
                    )}
                  </tbody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Resumo de caixa</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Caixas abertos agora</dt>
                    <dd className="tabular-nums">{s.cash.openSessions}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Dinheiro esperado nas gavetas abertas</dt>
                    <dd className="tabular-nums">{formatBRL(s.cash.openExpectedCents)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Caixas fechados no período</dt>
                    <dd className="tabular-nums">{s.cash.closedSessions}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Faltas / sobras</dt>
                    <dd className="tabular-nums">
                      <span className={s.cash.shortageCents > 0 ? 'text-destructive' : ''}>
                        − {formatBRL(s.cash.shortageCents)}
                      </span>
                      {' / '}+ {formatBRL(s.cash.surplusCents)}
                    </dd>
                  </div>
                </dl>
                <Button variant="ghost" size="sm" className="mt-1 -ml-3" asChild>
                  <Link to="/caixa/historico">Ver histórico de caixas</Link>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Estoque baixo</CardTitle>
              </CardHeader>
              <CardContent>
                <p
                  className={`text-2xl font-semibold tabular-nums ${s.lowStockCount > 0 ? 'text-warning' : ''}`}
                  data-testid="kpi-low-stock"
                >
                  {s.lowStockCount}
                </p>
                <p className="text-sm text-muted-foreground">variante(s) no mínimo ou abaixo.</p>
                <Button variant="ghost" size="sm" className="mt-1 -ml-3" asChild>
                  <Link to="/estoque-baixo">Ver lista</Link>
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {s?.online && channel !== 'pdv' && (
        <div className={showPdv ? 'mt-6' : undefined}>
          <OnlineOverview online={s.online} />
        </div>
      )}
      {s && !s.online && channel !== 'pdv' && (
        <p className="mt-4 text-sm text-muted-foreground">Relatório da Nuvemshop indisponível.</p>
      )}

      {showPdv && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Movimentações recentes</CardTitle>
          </CardHeader>
          <CardContent>
            <ErrorNotice error={recent.error} />
            {recent.isLoading && <LoadingSkeleton label="Carregando vendas recentes" />}
            <ul className="divide-y text-sm">
              {recent.data?.items.map((m) => (
                <li
                  key={`${m.type}-${m.id}`}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <div className="min-w-0">
                    <p>
                      {LEDGER_LABEL[m.type]}
                      {m.method &&
                        ` · ${PAYMENT_METHOD_LABEL[m.method as keyof typeof PAYMENT_METHOD_LABEL]}`}
                      {m.saleId && (
                        <>
                          {' · '}
                          <Link
                            className="underline-offset-2 hover:underline"
                            to={`/vendas/${m.saleId}`}
                          >
                            venda #{m.saleNumber}
                          </Link>
                        </>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatDateTime(m.at)} · {m.operatorName}
                      {m.description ? ` · ${m.description}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums">{formatBRL(m.amountCents)}</span>
                </li>
              ))}
              {recent.data?.items.length === 0 && (
                <li className="py-4 text-muted-foreground">Sem movimentações.</li>
              )}
            </ul>
          </CardContent>
        </Card>
      )}
      {s && (
        <p className="mt-2 text-xs text-muted-foreground">
          Período: {formatDateOnly(s.period.from)} a {formatDateOnly(s.period.to)} (fuso da loja).
        </p>
      )}
    </>
  );
}
