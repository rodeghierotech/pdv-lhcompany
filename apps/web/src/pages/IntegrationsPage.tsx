import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmAction } from '@/components/ConfirmAction';
import { ErrorNotice, PageHeader } from '@/components/shared';
import { LoadingSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/display';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/lib/api';
import { describeApiError } from '@/lib/errors';
import { formatDateTime } from '@/lib/utils';

export interface IntegrationStatus {
  appConfigured: boolean;
  webhookUrl: string | null;
  connection: {
    status: 'ativa' | 'revogada' | 'autorizacao_invalida' | 'desconectada';
    storeId: string;
    scope: string | null;
    connectedAt: string;
    lastEventAt: string | null;
    lastStockConfirmedAt: string | null;
    lastReconcileAt: string | null;
    lastError: string | null;
    restockOnCancel: boolean;
    rateLimitRemaining: number | null;
  } | null;
  counts: {
    linkedVariants: number;
    unlinkedVariants: number;
    outboxPending: number;
    outboxFailed: number;
    eventsPending: number;
    eventsFailed: number;
    openIssues: number;
  };
  oldestPendingStockAt: string | null;
  stockInSync: boolean;
}

interface Issue {
  id: string;
  kind: string;
  title: string;
  details: Record<string, unknown>;
  createdAt: string;
  orderNumber: string | null;
  sku: string | null;
}
interface LinkRow {
  variantId: string;
  sku: string;
  productName: string;
  localStock: number;
  suggestionIssue: 'sku_not_found' | 'sku_duplicate' | 'variant_unavailable' | null;
  link: { id: string; remoteStockSeen: number | null } | null;
  suggestion: {
    externalVariantId: string;
    name: string;
    sku: string | null;
    stock: number | null;
  } | null;
}
interface OutboxRow {
  id: string;
  status: string;
  delta: number;
  attempts: number;
  lastError: string | null;
  note: string | null;
  createdAt: string;
  sku: string;
}
interface EventRow {
  id: string;
  source: string;
  event: string;
  entityId: string | null;
  status: string;
  attempts: number;
  lastError: string | null;
  receivedAt: string;
}
interface OrderRow {
  id: string;
  number: string | null;
  status: string;
  paymentStatus: string;
  paidAt: string | null;
  items: Array<{ sku: string | null; quantity: number; stockStatus: string }>;
}

const CONNECTION_LABEL: Record<string, string> = {
  ativa: 'Conectada',
  revogada: 'Acesso revogado',
  autorizacao_invalida: 'Autorização inválida — reconecte',
  desconectada: 'Desconectada',
};
const KIND_LABEL: Record<string, string> = {
  sem_estoque: 'Pedido pago sem estoque',
  item_nao_mapeado: 'Item sem vínculo',
  estoque_divergente: 'Estoque divergente',
  reembolso_revisar: 'Reembolso a revisar',
  pedido_editado: 'Pedido editado',
  estoque_remoto_insuficiente: 'Estoque remoto insuficiente',
  multiplas_locations: 'Múltiplas locations',
  envio_incerto: 'Envio de estoque incerto',
};
const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'destructive' | 'secondary'> = {
  enviado: 'success',
  processado: 'success',
  pendente: 'warning',
  enviando: 'warning',
  processando: 'warning',
  falha: 'destructive',
  conflito: 'destructive',
  ignorado: 'secondary',
  cancelado: 'secondary',
};
const LINK_SUGGESTION_LABEL: Record<NonNullable<LinkRow['suggestionIssue']>, string> = {
  sku_not_found: 'SKU sem correspondência no catálogo importado',
  sku_duplicate: 'SKU duplicado na Nuvemshop',
  variant_unavailable: 'Variante indisponível para vinculação',
};
const when = (d: string | null) => (d ? formatDateTime(d) : '—');

type Tab = 'resumo' | 'produtos' | 'pendencias' | 'pedidos' | 'estoque' | 'eventos';
const TABS: Array<[Tab, string]> = [
  ['resumo', 'Resumo'],
  ['produtos', 'Produtos'],
  ['pendencias', 'Pendências'],
  ['pedidos', 'Pedidos online'],
  ['estoque', 'Fila de estoque'],
  ['eventos', 'Eventos'],
];

function useInvalidate() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['integration'] });
}

function Summary({ status }: { status: IntegrationStatus }) {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const c = status.connection;
  const webhookCheck = useQuery({
    queryKey: ['integration', 'webhooks', c?.storeId, c?.connectedAt, status.webhookUrl],
    queryFn: () =>
      api<{ status: 'active' | 'partial' | 'inactive' | 'unavailable' }>(
        '/integrations/nuvemshop/webhooks/status',
      ),
    enabled: c?.status === 'ativa' && !!status.webhookUrl,
    staleTime: 60_000,
    retry: false,
  });
  const webhookStatus = webhookCheck.isError ? undefined : webhookCheck.data?.status;
  const canActivate = webhookStatus === 'inactive' || webhookStatus === 'partial';
  const activationLabel =
    webhookStatus === 'partial' ? 'Completar ativação' : 'Ativar avisos automáticos';
  const webhookLabel = !status.webhookUrl
    ? 'Ativação indisponível neste ambiente'
    : webhookCheck.isFetching
      ? 'Verificando na Nuvemshop'
      : webhookStatus === 'active'
        ? 'Ativos'
        : webhookStatus === 'partial'
          ? 'Ativação incompleta'
          : webhookStatus === 'inactive'
            ? 'Ainda não ativados'
            : 'Não foi possível confirmar';
  const fail = (e: unknown) => toast.error(describeApiError(e));
  const install = useMutation({
    mutationFn: () =>
      api<{ url: string }>('/integrations/nuvemshop/install-url', { method: 'POST' }),
    onSuccess: ({ url }) => window.location.assign(url),
    onError: fail,
  });
  const syncNow = useMutation({
    mutationFn: () => api('/integrations/nuvemshop/sync-now', { method: 'POST' }),
    onSuccess: () => {
      toast.success('Ciclo executado');
      invalidate();
    },
    onError: fail,
  });
  const register = useMutation({
    mutationFn: () =>
      api<{ created: string[] }>('/integrations/nuvemshop/webhooks/register', { method: 'POST' }),
    onSuccess: (r) => {
      toast.success(
        r.created.length > 0
          ? 'Avisos automáticos da Nuvemshop ativados.'
          : 'Os avisos automáticos da Nuvemshop já estavam ativos.',
      );
    },
    onSettled: invalidate,
  });
  const disconnect = useMutation({
    mutationFn: () => api('/integrations/nuvemshop/disconnect', { method: 'POST' }),
    onSuccess: invalidate,
  });
  const restock = useMutation({
    mutationFn: (v: boolean) =>
      api('/integrations/nuvemshop/settings', { method: 'PATCH', body: { restockOnCancel: v } }),
    onSuccess: invalidate,
    onError: fail,
  });
  const n = status.counts;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Conexão</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {!status.appConfigured && (
            <p className="rounded-md border border-warning/40 bg-warning/10 p-3" role="alert">
              Aplicativo Nuvemshop não configurado no servidor (NUVEMSHOP_APP_ID /
              NUVEMSHOP_CLIENT_SECRET). Nenhuma comunicação com a loja é feita sem essas
              credenciais.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={c?.status === 'ativa' ? 'success' : c ? 'destructive' : 'secondary'}
              data-testid="connection-status"
            >
              {c ? CONNECTION_LABEL[c.status] : 'Não conectada'}
            </Badge>
            {c && <span className="text-muted-foreground">Loja {c.storeId}</span>}
          </div>
          {c?.lastError && <p className="text-xs text-destructive">Último erro: {c.lastError}</p>}
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">Último evento recebido</dt>
              <dd>{when(c?.lastEventAt ?? null)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Último estoque confirmado pela loja</dt>
              <dd>{when(c?.lastStockConfirmedAt ?? null)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Última reconciliação</dt>
              <dd>{when(c?.lastReconcileAt ?? null)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Limite de requisições restante</dt>
              <dd>{c?.rateLimitRemaining ?? '—'}</dd>
            </div>
          </dl>
          <div
            className={`rounded-md border p-3 ${status.stockInSync ? 'border-success/40' : 'border-warning/40'}`}
            data-testid="stock-sync-state"
          >
            {status.stockInSync
              ? 'Estoque confirmado pela Nuvemshop: nenhuma atualização pendente.'
              : `Estoque NÃO confirmado: ${n.outboxPending} pendente(s), ${n.outboxFailed} em falha/conflito${status.oldestPendingStockAt ? ` — mais antigo em ${when(status.oldestPendingStockAt)}` : ''}.`}
          </div>
          {c?.status === 'ativa' && (
            <div className="flex flex-wrap items-center gap-2" aria-live="polite">
              <span className="font-medium">Avisos automáticos</span>
              <Badge variant={webhookStatus === 'active' ? 'success' : 'secondary'}>
                {webhookLabel}
              </Badge>
              {status.webhookUrl && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={webhookCheck.isFetching || register.isPending}
                  onClick={() => void webhookCheck.refetch()}
                >
                  Verificar status
                </Button>
              )}
            </div>
          )}
          {can('integration:manage') && (
            <div className="flex flex-wrap gap-2">
              {status.appConfigured && (
                <Button
                  size="sm"
                  variant={c?.status === 'ativa' ? 'outline' : 'default'}
                  disabled={install.isPending}
                  onClick={() => install.mutate()}
                >
                  {c?.status === 'ativa' ? 'Reautorizar' : 'Conectar à Nuvemshop'}
                </Button>
              )}
              {c?.status === 'ativa' && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={syncNow.isPending}
                  onClick={() => syncNow.mutate()}
                >
                  <RefreshCw className={syncNow.isPending ? 'animate-spin' : ''} /> Sincronizar e
                  reconciliar agora
                </Button>
              )}
            </div>
          )}
          {can('integration:admin') && c?.status === 'ativa' && (
            <div className="space-y-2 border-t pt-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={c.restockOnCancel}
                  onChange={(e) => restock.mutate(e.target.checked)}
                  aria-describedby="nuvemshop-restock-help"
                />
                Devolver produtos ao estoque quando um pedido online for cancelado
              </label>
              <p id="nuvemshop-restock-help" className="text-xs text-muted-foreground">
                O PDV devolve apenas as quantidades que já foram descontadas pelo pedido.
              </p>
              <div className="flex flex-wrap gap-2">
                {canActivate && (
                  <ConfirmAction
                    trigger={
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={webhookCheck.isFetching || register.isPending}
                      >
                        {activationLabel}
                      </Button>
                    }
                    title={activationLabel}
                    description="A Nuvemshop será configurada para avisar este PDV quando houver novos pedidos, pagamentos ou cancelamentos."
                    confirmLabel="Ativar avisos"
                    onConfirm={() => register.mutateAsync()}
                  />
                )}
                <ConfirmAction
                  trigger={
                    <Button size="sm" variant="destructive" disabled={disconnect.isPending}>
                      Desconectar loja
                    </Button>
                  }
                  title="Desconectar a Nuvemshop"
                  description="O PDV vai parar de sincronizar pedidos e estoque com a Nuvemshop. Para voltar a sincronizar, conecte a loja novamente."
                  confirmLabel="Desconectar loja"
                  destructive
                  onConfirm={() => disconnect.mutateAsync()}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <Card className="@container overflow-hidden">
        <dl
          aria-label="Indicadores da integração"
          className="grid grid-cols-2 gap-px bg-border @min-[30rem]:grid-cols-3 @min-[56rem]:grid-cols-6"
        >
          {(
            [
              ['Variantes vinculadas', n.linkedVariants],
              ['Sem vínculo', n.unlinkedVariants],
              ['Pendências abertas', n.openIssues],
              ['Estoque a enviar', n.outboxPending],
              ['Envios com falha', n.outboxFailed],
              ['Eventos com falha', n.eventsFailed],
            ] as const
          ).map(([label, count]) => (
            <div
              key={label}
              className="flex min-w-0 flex-col gap-2 bg-card px-4 py-3 sm:px-5 sm:py-4"
            >
              <dt className="text-xs leading-4 font-medium text-muted-foreground">{label}</dt>
              <dd className="mt-auto text-2xl leading-none font-semibold tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

function ImportedCostCorrection({ storeId }: { storeId: string }) {
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState<{ variants: number; lots: number } | null>(null);
  const correction = useMutation({
    mutationFn: (apply: boolean) =>
      api<{ checked: number; variants: number; lots: number }>(
        '/integrations/nuvemshop/catalog/correct-costs',
        { method: 'POST', body: { storeId, apply }, timeoutMs: 60_000 },
      ),
    onSuccess: (result, apply) => {
      if (!apply) {
        setPreview(result);
        return;
      }
      setPreview(null);
      toast.success(
        `Custos corrigidos em ${result.variants} variante(s) e ${result.lots} lote(s).`,
      );
      for (const key of ['products', 'product', 'lots', 'pos-search']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (error) => toast.error(describeApiError(error)),
  });

  return (
    <div className="space-y-2 rounded-md border p-3">
      <Button
        variant="outline"
        disabled={correction.isPending}
        onClick={() => correction.mutate(false)}
      >
        Conferir custos importados
      </Button>
      {preview && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground" role="status">
            {preview.variants} variante(s) e {preview.lots} lote(s) com custo disponível para
            corrigir.
          </p>
          {preview.variants + preview.lots > 0 && (
            <ConfirmAction
              trigger={<Button disabled={correction.isPending}>Aplicar correção de custos</Button>}
              title="Corrigir custos da importação"
              description="Preenche os custos zerados identificados na loja. Quantidades, vínculos e vendas já registradas são preservados."
              confirmLabel="Aplicar correção"
              onConfirm={() => correction.mutateAsync(true)}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Products({ storeId }: { storeId?: string }) {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const [filter, setFilter] = useState<'todos' | 'vinculados' | 'nao_vinculados'>('nao_vinculados');
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['integration', 'links', filter, q],
    queryFn: () =>
      api<{ items: LinkRow[] }>('/integrations/nuvemshop/links', {
        query: { filter, q: q || undefined },
      }),
  });
  const importCat = useMutation({
    mutationFn: () =>
      api<{
        productsCreated: number;
        variantsCreated: number;
        variantsLinked: number;
        alreadyLinked: number;
        skippedVariants: number;
        skipped: Record<string, number>;
        untrackedStock: number;
        generatedBarcodes: number;
      }>('/integrations/nuvemshop/catalog/import', { method: 'POST', timeoutMs: 60_000 }),
    onSuccess: (r) => {
      const skipLabels: Record<string, string> = {
        sku_missing: 'sem SKU',
        sku_invalid: 'SKU inválido',
        sku_duplicate: 'SKU duplicado',
        local_variant_inactive: 'variante local inativa',
        local_variant_already_linked: 'variante local já vinculada a outra variante da loja',
        product_name_invalid: 'nome inválido',
        price_unavailable: 'preço indisponível',
        stock_unavailable: 'estoque inválido',
        multiple_locations: 'múltiplos locais de estoque',
      };
      const skipped = Object.entries(r.skipped)
        .filter(([, count]) => count > 0)
        .map(([reason, count]) => `${skipLabels[reason] ?? reason}: ${count}`)
        .join(', ');
      toast.success(
        `Importação concluída: ${r.productsCreated} produto(s), ${r.variantsCreated} variante(s) cadastrada(s), ${r.variantsLinked} vínculo(s) novo(s), ${r.alreadyLinked} já vinculado(s).` +
          (r.skippedVariants ? ` Ignoradas: ${r.skippedVariants} (${skipped}).` : '') +
          (r.untrackedStock
            ? ` ${r.untrackedStock} sem estoque controlado iniciaram em zero.`
            : '') +
          (r.generatedBarcodes
            ? ` ${r.generatedBarcodes} código(s) de barras interno(s) gerado(s).`
            : ''),
      );
      invalidate();
    },
    onError: (e) => toast.error(describeApiError(e)),
  });
  const link = useMutation({
    mutationFn: (v: { variantId: string; externalVariantId: string }) =>
      api('/integrations/nuvemshop/links', { method: 'POST', body: v }),
    onSuccess: () => {
      toast.success('Vínculo criado (o estoque não foi alterado)');
      invalidate();
    },
    onError: (e) => toast.error(describeApiError(e)),
  });
  const unlink = useMutation({
    mutationFn: (id: string) => api(`/integrations/nuvemshop/links/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  const manage = can('integration:manage');
  return (
    <Card>
      <CardHeader>
        <CardTitle>Vínculo de produtos</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Select
            aria-label="Filtro"
            className="w-44"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
          >
            <option value="nao_vinculados">Sem vínculo</option>
            <option value="vinculados">Vinculados</option>
            <option value="todos">Todos</option>
          </Select>
          <Input
            aria-label="Buscar"
            placeholder="SKU ou nome"
            className="max-w-xs"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {manage && (
            <ConfirmAction
              trigger={
                <Button variant="outline" disabled={importCat.isPending}>
                  Importar e cadastrar produtos
                </Button>
              }
              title="Importar catálogo da Nuvemshop"
              description="Produtos ainda não cadastrados serão criados pelo SKU, com o preço e o estoque atual da loja. O estoque inicial será registrado como movimentação auditada; se a loja não controlar o estoque da variante, ela começará em zero. Produtos existentes serão apenas vinculados, sem alterações. Variantes sem SKU ou com SKU duplicado serão ignoradas."
              confirmLabel="Importar catálogo"
              onConfirm={() => importCat.mutateAsync()}
            />
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Cria variantes novas pelo SKU com preço, custo informado pela loja e estoque inicial
          auditado. Variantes existentes mantêm seus dados. SKUs ausentes ou duplicados são
          ignorados. Sem um custo válido, o cadastro começa com R$ 0,00. Após a importação, o PDV é
          a fonte do estoque.
        </p>
        {manage && storeId && <ImportedCostCorrection key={storeId} storeId={storeId} />}
        {list.error && <ErrorNotice error={list.error} />}
        {list.isLoading && <LoadingSkeleton label="Carregando produtos da integração" />}
        <ul className="divide-y">
          {list.data?.items.map((r) => (
            <li
              key={r.variantId}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <div>
                <p className="font-medium">
                  {r.productName} <span className="text-muted-foreground">· {r.sku}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  PDV: {r.localStock}
                  {r.link
                    ? ` · Loja (última leitura): ${r.link.remoteStockSeen ?? 'ilimitado'}`
                    : ''}
                  {!r.link && r.suggestion
                    ? ` · Sugestão por SKU: ${r.suggestion.name} (estoque ${r.suggestion.stock ?? 'ilimitado'})`
                    : ''}
                  {!r.link && !r.suggestion && r.suggestionIssue
                    ? ` · ${LINK_SUGGESTION_LABEL[r.suggestionIssue]}`
                    : ''}
                </p>
              </div>
              {manage && r.link && (
                <ConfirmAction
                  trigger={
                    <Button size="sm" variant="outline" disabled={unlink.isPending}>
                      Desvincular
                    </Button>
                  }
                  title="Desvincular variante"
                  description={`Remover o vínculo de ${r.productName} (${r.sku}) com a Nuvemshop.`}
                  confirmLabel="Desvincular variante"
                  onConfirm={() => unlink.mutateAsync(r.link!.id)}
                />
              )}
              {manage && !r.link && r.suggestion && (
                <Button
                  size="sm"
                  disabled={link.isPending}
                  onClick={() =>
                    link.mutate({
                      variantId: r.variantId,
                      externalVariantId: r.suggestion!.externalVariantId,
                    })
                  }
                >
                  Vincular
                </Button>
              )}
            </li>
          ))}
          {list.data?.items.length === 0 && (
            <li className="py-6 text-center text-sm text-muted-foreground">Nada para mostrar.</li>
          )}
        </ul>
      </CardContent>
    </Card>
  );
}

function IssueItem({ issue }: { issue: Issue }) {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState('');
  const resolve = useMutation({
    mutationFn: (action: string) =>
      api(`/integrations/issues/${issue.id}/resolve`, {
        method: 'POST',
        body: { action, note: note || undefined },
      }),
    onSuccess: () => {
      setOpen(false);
      toast.success('Pendência resolvida');
      invalidate();
    },
  });
  const manage = can('integration:manage');
  return (
    <li className="space-y-2 py-3" data-testid="integration-issue">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="warning">{KIND_LABEL[issue.kind] ?? issue.kind}</Badge>
        <span className="text-sm">{issue.title}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {formatDateTime(issue.createdAt)}
        {issue.sku ? ` · ${issue.sku}` : ''}
      </p>
      {manage && (
        <Dialog
          open={open}
          onOpenChange={(next) => {
            if (resolve.isPending) return;
            if (next) {
              setNote('');
              setAction('');
              resolve.reset();
            }
            setOpen(next);
          }}
        >
          <DialogTrigger asChild>
            <Button size="sm" variant="outline">
              Resolver pendência
            </Button>
          </DialogTrigger>
          <DialogContent
            title="Resolver pendência"
            description={issue.title}
            closeDisabled={resolve.isPending}
          >
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (action && !resolve.isPending) resolve.mutate(action);
              }}
            >
              <Field label="Ação" htmlFor="issue-action">
                <Select
                  id="issue-action"
                  value={action}
                  onChange={(e) => setAction(e.target.value)}
                >
                  <option value="">Selecione uma ação</option>
                  {(issue.kind === 'estoque_divergente' || issue.kind === 'envio_incerto') && (
                    <>
                      <option value="aceitar_remoto">Aceitar estoque da loja</option>
                      <option value="enviar_local">Enviar estoque do PDV</option>
                    </>
                  )}
                  {(issue.kind === 'sem_estoque' || issue.kind === 'item_nao_mapeado') && (
                    <option value="baixar_agora">Baixar estoque agora</option>
                  )}
                  <option value="ignorar">Marcar como tratada</option>
                </Select>
              </Field>
              {action === 'enviar_local' && (
                <p className="text-sm text-warning">
                  Ao confirmar, o estoque da loja será sobrescrito com o valor do PDV.
                </p>
              )}
              <Field label="Observação (opcional)" htmlFor="issue-note">
                <Input id="issue-note" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <ErrorNotice error={resolve.error} />
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="ghost" disabled={resolve.isPending}>
                    Cancelar
                  </Button>
                </DialogClose>
                <Button
                  type="submit"
                  variant={action === 'enviar_local' ? 'destructive' : 'default'}
                  disabled={!action || resolve.isPending}
                >
                  Confirmar ação
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </li>
  );
}

function Issues() {
  const q = useQuery({
    queryKey: ['integration', 'issues'],
    queryFn: () => api<{ items: Issue[] }>('/integrations/issues'),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pendências e conflitos</CardTitle>
      </CardHeader>
      <CardContent>
        {q.error && <ErrorNotice error={q.error} />}
        {q.isLoading && <LoadingSkeleton label="Carregando dados da integração" />}
        <ul className="divide-y">
          {q.data?.items.map((i) => (
            <IssueItem key={i.id} issue={i} />
          ))}
        </ul>
        {q.data?.items.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhuma pendência aberta.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Orders() {
  const q = useQuery({
    queryKey: ['integration', 'orders'],
    queryFn: () => api<{ items: OrderRow[] }>('/integrations/orders'),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pedidos online</CardTitle>
      </CardHeader>
      <CardContent>
        {q.error && <ErrorNotice error={q.error} />}
        {q.isLoading && <LoadingSkeleton label="Carregando dados da integração" />}
        <ul className="divide-y text-sm">
          {q.data?.items.map((o) => (
            <li key={o.id} className="py-2">
              <p className="font-medium">
                #{o.number ?? o.id} <Badge variant="secondary">{o.status}</Badge>{' '}
                <Badge variant={o.paymentStatus === 'paid' ? 'success' : 'warning'}>
                  {o.paymentStatus}
                </Badge>
              </p>
              <p className="text-xs text-muted-foreground">
                {o.items
                  .map((i) => `${i.quantity}× ${i.sku ?? 'item'} (${i.stockStatus})`)
                  .join(' · ')}
              </p>
            </li>
          ))}
        </ul>
        {q.data?.items.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum pedido recebido.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Outbox() {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const q = useQuery({
    queryKey: ['integration', 'outbox'],
    queryFn: () => api<{ items: OutboxRow[] }>('/integrations/outbox'),
  });
  const retry = useMutation({
    mutationFn: (id: string) => api(`/integrations/outbox/${id}/retry`, { method: 'POST' }),
    onSuccess: invalidate,
    onError: (e) => toast.error(describeApiError(e)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Fila de atualização de estoque</CardTitle>
      </CardHeader>
      <CardContent>
        {q.error && <ErrorNotice error={q.error} />}
        {q.isLoading && <LoadingSkeleton label="Carregando dados da integração" />}
        <ul className="divide-y text-sm">
          {q.data?.items.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p>
                  {o.sku} · {o.delta > 0 ? '+' : ''}
                  {o.delta}{' '}
                  <Badge variant={STATUS_VARIANT[o.status] ?? 'secondary'}>
                    {o.status === 'enviado' ? 'confirmado pela loja' : o.status}
                  </Badge>
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(o.createdAt)} · tentativas: {o.attempts}
                  {o.note ? ` · ${o.note}` : ''}
                  {o.lastError ? ` · ${o.lastError}` : ''}
                </p>
              </div>
              {can('integration:manage') && ['falha', 'conflito'].includes(o.status) && (
                <Button size="sm" variant="outline" onClick={() => retry.mutate(o.id)}>
                  Reprocessar
                </Button>
              )}
            </li>
          ))}
        </ul>
        {q.data?.items.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">Fila vazia.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Events() {
  const { can } = useAuth();
  const invalidate = useInvalidate();
  const q = useQuery({
    queryKey: ['integration', 'events'],
    queryFn: () => api<{ items: EventRow[] }>('/integrations/events'),
  });
  const retry = useMutation({
    mutationFn: (id: string) => api(`/integrations/events/${id}/retry`, { method: 'POST' }),
    onSuccess: invalidate,
    onError: (e) => toast.error(describeApiError(e)),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Eventos recebidos</CardTitle>
      </CardHeader>
      <CardContent>
        {q.error && <ErrorNotice error={q.error} />}
        {q.isLoading && <LoadingSkeleton label="Carregando dados da integração" />}
        <ul className="divide-y text-sm">
          {q.data?.items.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p>
                  {e.event} {e.entityId ? `#${e.entityId}` : ''}{' '}
                  <Badge variant={STATUS_VARIANT[e.status] ?? 'secondary'}>{e.status}</Badge>{' '}
                  <span className="text-xs text-muted-foreground">({e.source})</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(e.receivedAt)} · tentativas: {e.attempts}
                  {e.lastError ? ` · ${e.lastError}` : ''}
                </p>
              </div>
              {can('integration:manage') && ['falha', 'ignorado'].includes(e.status) && (
                <Button size="sm" variant="outline" onClick={() => retry.mutate(e.id)}>
                  Reprocessar
                </Button>
              )}
            </li>
          ))}
        </ul>
        {q.data?.items.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum evento.</p>
        )}
      </CardContent>
    </Card>
  );
}

export function IntegrationsPage() {
  const [tab, setTab] = useState<Tab>('resumo');
  const status = useQuery({
    queryKey: ['integration', 'status'],
    queryFn: () => api<IntegrationStatus>('/integrations/nuvemshop/status'),
    refetchInterval: 15_000,
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Integração Nuvemshop" />
      {status.error && <ErrorNotice error={status.error} />}
      <div role="tablist" aria-label="Seções" className="flex flex-wrap gap-1">
        {TABS.map(([id, label]) => (
          <Button
            key={id}
            role="tab"
            aria-selected={tab === id}
            size="sm"
            variant={tab === id ? 'default' : 'outline'}
            onClick={() => setTab(id)}
          >
            {label}
            {id === 'pendencias' && status.data && status.data.counts.openIssues > 0
              ? ` (${status.data.counts.openIssues})`
              : ''}
          </Button>
        ))}
      </div>
      {tab === 'resumo' && status.isLoading && <LoadingSkeleton label="Carregando conexão" />}
      {tab === 'resumo' && status.data && <Summary status={status.data} />}
      {tab === 'produtos' && (
        <Products
          storeId={
            status.data?.connection?.status === 'ativa' ? status.data.connection.storeId : undefined
          }
        />
      )}
      {tab === 'pendencias' && <Issues />}
      {tab === 'pedidos' && <Orders />}
      {tab === 'estoque' && <Outbox />}
      {tab === 'eventos' && <Events />}
    </div>
  );
}
