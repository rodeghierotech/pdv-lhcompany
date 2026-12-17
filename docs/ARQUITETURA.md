# Arquitetura — PDV LH Company

Base reutilizável da Rodeghiero Tech. Primeira implantação: LH Company. Sem multi-tenancy: um cliente = um banco + um deploy.

## 1. Visão geral

A identidade visual da LH Company usa tokens CSS e arquivos públicos do frontend para o monograma, o favicon e os ícones da PWA.

O layout autenticado compartilha as rotas e permissões entre desktop e mobile. No desktop, a sidebar fixa concentra a navegação. No mobile, os atalhos de operação ficam na barra inferior e as demais rotas autorizadas ficam no menu Mais.

O layout usa o mesmo componente de crédito da Rodeghiero Tech nos dois rodapés. O componente renderiza o texto e a logo servida pelo frontend, com um link que abre o Instagram em nova aba. O frontend aplica a preferência de tema no elemento raiz antes de renderizar e salva a escolha no navegador, com tema claro como padrão.

A tela de venda mantém um único rascunho ao navegar entre Carrinho, Cliente e Pagamento. Os diálogos de cadastro rápido e desconto geral atualizam esse rascunho na etapa atual. Somente a última etapa registra a venda pela API ou enfileira a operação offline conforme as regras existentes.

Diálogos de cadastro e ações de gestão reutilizam as mesmas rotas de API. O cadastro de produto usa o mesmo formulário no modal do catálogo e no endereço direto de cadastro.

```
 Navegador (PWA)          Vercel (arquitetura alvo)             Externo
┌───────────────────┐    ┌──────────────────────────┐
│ React + shadcn    │    │ API Fastify (REST)       │
│ IndexedDB (fila)  │◄──►│  módulos de domínio      │──► Supabase PostgreSQL
│ Service Worker    │    │ Ciclo (outbox/sync)      │──► API Nuvemshop
└───────────────────┘    │ Webhook receiver         │◄── Webhooks Nuvemshop
                         └──────────────────────────┘
```

Monorepo pnpm: `apps/web`, `apps/api`, `packages/shared` (schemas zod, tipos, permissões, dinheiro).

## 2. Módulos e fronteiras

| Módulo (`apps/api/src/modules`) | Responsabilidade                                    | Status |
| ------------------------------- | --------------------------------------------------- | ------ |
| `auth`                          | Usuários, login, JWT, papéis/permissões             | ✅ F2  |
| `audit`                         | Registro append-only de ações sensíveis             | ✅ F2  |
| `catalog`                       | Categorias, produtos, variantes (SKU, preço, custo) | ✅ F3  |
| `inventory`                     | Lotes, movimentações imutáveis, saldo               | ✅ F3  |
| `sales`                         | Vendas, itens, pagamentos, cancelamento/devolução   | ⬜ F5  |
| `customers`                     | Clientes, fiado, recebimentos                       | ⬜ F6  |
| `cash`                          | Sessões de caixa, movimentos, despesas              | ⬜ F6  |
| `reports`                       | Leituras agregadas (dashboard)                      | ⬜ F7  |
| `sync`                          | Fila offline: dedupe, dependências, resultado       | ⬜ F8  |
| `integrations/nuvemshop`        | Webhooks, outbox, vínculos, worker, reconciliação   | 🟡 F9  |

Regra de dependência: `integrations/*` → núcleo, nunca o contrário. O núcleo publica eventos na **outbox**; integrações consomem. O único ponto de contato é o trigger `enqueue_nuvemshop_stock` em `stock_movements` (outbox transacional). Sem conexão ativa o módulo fica inerte (workers retornam `sem_conexao_ativa`) e o PDV opera normalmente.

Camadas: `routes` (HTTP + zod) → `service` (regra + transação) → `repo` (SQL).

## 3. Modelo de dados

### Implementado (migration `001_init.sql`)

- `users` (papel por `CHECK`), `audit_log` (append-only por trigger)
- `categories`, `products`, `product_variants` (SKU único, código de barras único opcional, preço/custo em centavos, estoque mínimo)
- `stock_batches` (lotes de entrada com custo unitário)
- `stock_movements` — **imutável** (trigger bloqueia `UPDATE`/`DELETE`), `quantity_delta <> 0`, `idempotency_key` único, `reverses_movement_id` único (um estorno por movimento)
- `stock_levels` — saldo por variante, **derivado por trigger** a partir das movimentações (nunca escrito pela aplicação)

### Planejado

`customers`, `sales`, `sale_items`, `payments`, `receivables` (fiado) e `receivable_payments`, `cash_sessions`, `cash_movements`, `expenses`, `devices`, `sync_operations`, `nuvemshop_mappings`, `integration_events`, `outbox_events`, `store_settings`.

### Invariantes

1. Saldo = soma das movimentações (garantido por trigger na mesma transação).
2. Movimentação/auditoria nunca são alteradas; correção = nova movimentação com `reverses_movement_id`.
3. Dinheiro em centavos inteiros (`integer`/`bigint`).
4. Entrada de estoque: lote + movimentação na mesma transação.
5. Estoque negativo: **bloqueado** em ajuste manual/baixa de pedido online; **permitido** quando originado de venda física (a venda prevalece), sinalizando conflito (fase 5/8).

## 4. Autenticação e autorização

- Login e-mail/senha; hash `scrypt` (Node `crypto`, sem dependência extra) com salt por usuário.
- JWT de acesso (HS256, `ACCESS_TTL`, padrão 8 h) contendo `sub` e `role`. Papéis: `admin`, `gerente`, `vendedor`.
- Permissões declaradas em `packages/shared` (`ROLE_PERMISSIONS`) e verificadas no backend por rota; a UI apenas esconde o que o papel não pode usar.
- Rate limit em `/auth/login`. Usuário inativo não autentica (checado a cada requisição autenticada).

### Autorização offline (fase 8)

Concessão assinada (**HMAC-SHA256**, chave derivada do `JWT_SECRET` por HKDF) com `{sub, role, did (deviceId), iat, exp ≤ 8 h, jti}`, emitida por `POST /auth/offline-grant` (exige sessão online). Só o servidor emite e verifica; o cliente a trata como opaca (usa as datas apenas para a interface) e **não pode forjar nem renovar** — a validade real é imposta no servidor. A sincronização é autenticada pelo próprio grant (o JWT pode ter expirado durante a queda); o papel e a ativação do usuário são lidos do banco no momento da sincronização. Cada operação precisa ter sido criada dentro da janela `[iat, exp]` (±5 min de tolerância de relógio), senão vira `conflito GRANT_EXPIRED`, não aprovável.

## 5. Offline-first e sincronização (fase 8 — implementado)

**Cliente (IndexedDB `pdv-offline`, lib `idb`):** `meta` (deviceId, sequência, sessão, grant, metadados do catálogo), `variants`, `customers`, `ops` (fila). Cada operação: `operationId` (UUID), `deviceId`, `sequence` monotônica (alocada na mesma transação que grava a venda e baixa o estoque local), `createdAt`, `dependsOn[]`, `reversesOperationId?`, `payload`, `grant` usado, `state` (`local` → `pendente` → `confirmada` | `falha_recuperavel` | `conflito`). O estado só vira `confirmada` com a resposta do servidor. Motor de envio único (Web Locks + promessa compartilhada); `pendente` interrompido por reinício é reenviado (idempotente). Catálogo não é substituído enquanto houver vendas não confirmadas.

**Servidor (`POST /sync/operations`, lote ordenado por sequência):**

1. Verifica a assinatura do grant e o `deviceId`; carrega o usuário (ativo, `sale:create`).
2. Por operação, em **uma transação**: `pg_advisory_xact_lock(operationId)`; consulta `sync_operations` — duplicata devolve o resultado anterior; hash diferente → `OPERATION_ID_REUSED`; `(device, sequence)` já usado → `SEQUENCE_REUSED`.
3. Janela do grant, permissão e dependências (`dependsOn` confirmadas; pendente → `falha_recuperavel`, em conflito → `conflito`).
4. Aplica com `createSaleTx` (mesmo serviço do online) dentro de um `SAVEPOINT`; o resultado é gravado na mesma transação. Erro inesperado (inclusive no COMMIT) → nada aplicado; resultado `falha_recuperavel` registrado em transação à parte.
5. `sales.created_at`, pagamentos e movimentação usam a data real da venda (limitada ao grant e a agora); `sales.origin = 'offline'`.

**Conflitos:** informativos (venda aplicada): `STOCK_NEGATIVE`, `PRICE_DIVERGED` (mantém o preço cobrado), `VARIANT_INACTIVE`. Bloqueantes (nada aplicado, estado `conflito`): desconto acima do limite/sem permissão, limite de crédito, variante inexistente, grant fora da janela, dependência bloqueada. Gerente/admin **aprovam** (só desconto/crédito) ou **descartam** com justificativa; auditado. Nunca estorno automático de venda física.

**Escopo offline:** somente venda paga integralmente e sem cliente. Fiado/parcial/cliente, cancelamento, devolução, estoque e configurações exigem o servidor.

## 6. Integração Nuvemshop (fase 9 — código implementado, testado com simulação, homologação pendente)

Módulo `apps/api/src/modules/nuvemshop/`: `client.ts` (adaptador HTTP, porta `NuvemshopApi`), `crypto.ts`, `connection.ts` (OAuth/estado), `events.ts` (webhooks), `orders.ts` (regras de pedido), `outbox.ts` (estoque → loja), `reconcile.ts`, `links.ts`, `worker.ts`, `routes.ts`. O adaptador é injetável (`makeApi`), por isso os testes usam uma loja falsa.

Na interface, “Ativar avisos automáticos” é o nome da ação administrativa de registro de webhooks. A confirmação explica que a Nuvemshop passará a avisar o PDV sobre mudanças nos pedidos.

A consulta de status dos avisos é uma leitura separada do resumo da integração. Ela compara as assinaturas da loja para o endereço deste PDV com os eventos esperados e informa se a configuração está completa, parcial ou ausente, sem criar assinaturas.

O relatório do Painel lê pedidos sincronizados em `online_orders` e `online_order_items` no mesmo snapshot do resumo do PDV. Para faturamento online, usa a data do pagamento no fuso da loja, exclui cancelamentos e reembolsos, inclusive parciais, e sinaliza pedidos pagos sem data ou valor. O ticket médio usa apenas pedidos com valor conhecido. As quantidades por variante vêm dos itens vinculados ou identificados na Nuvemshop. Recebimentos, gaveta, despesas, fiado e CSVs do PDV continuam usando os registros financeiros locais.

**Fonte da verdade por campo**

| Dado                                   | Fonte                            | Fluxo                                                                                 |
| -------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------- |
| Estoque disponível                     | Ledger local (`stock_movements`) | Importação inicial Nuvemshop só para variantes novas; depois PDV → loja por **delta** |
| Catálogo (nome, SKU, variantes)        | PDV após importação explícita    | Cria variantes ausentes da loja; SKU existente só vincula, sem sobrescrever dados     |
| Preço                                  | PDV após importação explícita    | Novos produtos usam o preço da loja; preço local existente não é alterado nem enviado |
| Pedido online (status/pagamento/itens) | Nuvemshop                        | Estado atual buscado na API; PDV só registra e baixa estoque                          |
| Credenciais                            | Banco (cifradas)                 | Nunca em env/log                                                                      |

**Fluxos**

- **Webhook:** valida HMAC do corpo cru → grava em `integration_events` (dedupe por hash enquanto pendente) → `200`. O worker busca o estado atual do pedido e aplica `applyOrderSnapshot` (idempotente por item). Varredura periódica por `orders_cursor` cobre eventos perdidos.
- **Importação de catálogo:** ação explícita de gerente/admin cria apenas variantes sem correspondência exata de SKU, associa os IDs externos e grava o saldo disponível como entrada inicial auditada. O campo cost da variante remota é convertido em centavos para o cadastro e o lote inicial. Custos ausentes ou inválidos resultam em zero. Correspondências locais são apenas vinculadas; SKUs ausentes/duplicados e variantes sem preço ou não suportadas são reportadas, sem criar um segundo cadastro.
- **Vínculo manual:** o SKU só sugere a correspondência; a API exige SKU único no cache atual, compara local/remoto sem diferenciar maiúsculas e mantém os IDs externos como identidade persistente. Sem correspondência, SKU duplicado, variante local inativa e variante remota removida têm erros distintos. O vínculo ativo é conferido antes das chamadas externas e novamente na transação; inserção e auditoria são atômicas. Consultas à Nuvemshop ficam fora da transação.
- Erros externos no vínculo e na importação do catálogo são registrados sem mensagens ou credenciais sensíveis e retornam classificação e status upstream. Falhas de rede sem status recebem 503. Os 401/403 upstream preservam a sessão do usuário e o estado da conexão.
- **Outbox:** trigger grava a linha na mesma transação do movimento; worker agrega por variante (um delta), com lease por vínculo, pré-leitura do remoto, backoff, classificação de erros e parada em 401/403. Movimentos de pedido online e chaves `nuvemshop:*` não voltam ao canal.
- **Reconciliação:** leitura periódica; divergência só vira pendência após 2 leituras iguais sem itens em trânsito; resolução humana relê o remoto.
- **Conflito de canais:** nunca sobrescreve estoque remoto com valor local antigo (delta, não absoluto). Venda física confirmada nunca é cancelada por pedido online; pedido pago sem saldo vira pendência de atendimento.
- Credenciais exclusivamente cifradas no banco (AES-256-GCM); app id/secret em variáveis de ambiente do backend e do worker.

## 7. Infraestrutura

- O [design de infraestrutura](superpowers/specs/2026-11-24-supabase-vercel-design.md) prevê dois projetos na Vercel (PWA e API), PostgreSQL no Supabase e ciclos da Nuvemshop acionados pelo Supabase Cron. A configuração e a validação estão descritas no [roteiro de deploy](DEPLOY_SUPABASE_VERCEL.md).
- Eventos da Nuvemshop reservados por uma função interrompida voltam a ser elegíveis após cinco minutos. Um token de reserva impede que uma execução antiga finalize um evento já reservado por outra.
- `NUVEMSHOP_SINGLE_STOCK_STORE_ID` permite vincular e sincronizar uma loja de estoque único previamente conferida quando `GET /locations` responde 403. A exceção vale apenas para o ID configurado e para essa consulta. Múltiplos locais informados pela loja ou pela variante continuam bloqueando a operação. Remova a configuração antes de adicionar outro local de estoque.
- Na varredura de pedidos, uma resposta 404 só representa lista vazia se a API também informar `x-total-count: 0`. Sem essa confirmação, o ciclo informa a falha e mantém o cursor para a próxima tentativa.
- Migrations: `pnpm db:migrate` (comando de pré-deploy), com lock consultivo para evitar corrida.
- Config por cliente: variáveis de ambiente + (futuro) `store_settings`; identidade visual por variáveis CSS/`VITE_*`.

## 8. Decisões (ADR resumido)

### Lotes de estoque (migration 017)

A entrega guarda o frete informado uma única vez. O recebimento distribui o frete pelas peças e registra o rateio em cada lote de variante. O estoque geral continua derivado das movimentações. A alocação imutável por lote registra, na mesma transação, a quantidade e o custo exato da baixa. O saldo presente no corte da migração entra como saldo de abertura do controle por lote, sem nova movimentação.

A variante conserva preço e etiqueta legada. O código do lote identifica a origem da venda presencial. Devoluções e cancelamentos repõem a alocação original, quando conhecida. A Nuvemshop baixa os lotes disponíveis em ordem de entrada. O catálogo offline preserva o lote escolhido e a sincronização registra divergência de saldo sem trocar o lote da venda física.

A busca do PDV e o catálogo offline informam os custos unitários mínimo e máximo do lote, calculados a partir do custo de compra e do frete rateado em centavos.

### Acréscimo nas vendas com cartão (migration 016)

O administrador configura débito e crédito em pontos-base. Campo vazio equivale a zero. A API recalcula o acréscimo somente sobre as parcelas pagas por cartão no fechamento da venda, agrupando o arredondamento por modalidade. O saldo fiado continua calculado sobre o valor dos itens que ficou sem pagamento. As vendas anteriores têm acréscimo zero.

A venda grava o acréscimo imutável e o distribui proporcionalmente entre as linhas em centavos. A devolução de cada linha inclui sua parte, e o cancelamento estorna os pagamentos efetivamente registrados. A autorização offline assina as taxas vigentes na emissão. A sincronização preserva essa referência, inclusive em aprovações posteriores, e recusa divergência entre a prévia e o cálculo autorizado.

### Despesas mensais e meios de pagamento (migration 015)

As despesas mensais têm valor em centavos, dia de vencimento e mês inicial. A API calcula o vencimento do período a partir do mês de cadastro no fuso da loja, ajustando para o último dia quando necessário. Uma competência pendente não gera lançamento. A confirmação manual cria um movimento auditável no caixa aberto do operador. O banco protege contra duplicidade por competência e só permite substituir um pagamento depois de seu estorno, mantendo todos os fatos.

As despesas avulsas e mensais usam dinheiro, Pix, débito ou crédito. As despesas anteriores continuam classificadas como dinheiro. Os relatórios de despesas incluem todas as modalidades. O dinheiro esperado na gaveta inclui apenas despesas e estornos em dinheiro.

### Data de nascimento do cliente

A rota `GET /customers/birthdays/today` exige `customer:read` e compara dia e mês no fuso da loja. Retorna somente identificador e nome dos clientes ativos.

O Painel e o aviso flutuante compartilham a consulta. O layout autenticado guarda no navegador a dispensa do aviso por usuário e dia no fuso da loja.

A migration 014 adiciona `customers.birth_date` como `date` opcional, sem preencher cadastros existentes. A API recebe datas civis em formato ISO e rejeita datas futuras no fuso da loja. O CPF/CNPJ pode ser omitido, enviado vazio ou removido. Quando informado, é normalizado para dígitos e sujeito à unicidade já existente. A data de nascimento fica fora do catálogo offline e seu valor não é replicado na auditoria.

### Código de barras interno (migration 010)

O catálogo gera um código sequencial com prefixo `LH` ao cadastrar uma variante sem código informado. O índice único continua protegendo o campo usado na busca online e no catálogo offline do PDV. A migration preserva os códigos existentes e marca os novos códigos internos como imutáveis no PostgreSQL. A rota `POST /variants/:id/barcode` exige `product:write`, retorna o código existente em reenvios e registra auditoria apenas quando gera um código.

As etiquetas usam Code 128 e a impressão nativa do navegador. O frontend pagina o documento em páginas de bobina horizontal de 100 × 30 mm com duas colunas de 50 × 30 mm. Cada cópia ocupa um adesivo. Se o total for ímpar, a última página usa apenas o primeiro adesivo. Quantidades de cópias pertencem ao documento de impressão e não geram movimentações.

O CSS de impressão centraliza o conteúdo dentro da área de cada adesivo da bobina, com recuo de 3 mm no topo e 1 mm nos demais lados. A fila de etiquetas usa a memória da aba e é compartilhada pelos diálogos de produtos e lotes. Ela mantém a seleção até a limpeza manual ou a recarga da página. A impressão nativa pode ser cancelada pelo operador, por isso abrir a impressão mantém a fila disponível. Nas etiquetas por lote, o código de barras continua identificando o lote para leitura no caixa.

O acerto de custos da Nuvemshop confere SKU único e IDs do vínculo ativo antes de preencher o custo zerado da variante importada. A migration 018 grava uma correção imutável por lote inicial importado e expõe seu custo efetivo nas consultas e nas novas alocações de saída. O lote original, as alocações históricas e as quantidades são preservados.

### Exclusão e arquivamento no catálogo

A rota `DELETE /variants/:id` exige `product:write`, registra auditoria e permite excluir somente variantes sem referências de histórico ou integração. A migration 012 permite que a projeção vazia de saldo acompanhe a exclusão. As referências de vendas, lotes, movimentos e integração continuam impedindo a exclusão. O arquivamento usa `active: false` na edição da variante e mantém todos os vínculos.

A rota `DELETE /products/:id` exige a mesma permissão. A exclusão do produto e de suas variantes é atômica. O arquivamento usa o estado ativo do produto e preserva o estado individual das variantes. A auditoria conserva a chave de criação do produto excluído para impedir que uma retentativa antiga recrie o cadastro. A migration 013 indexa essa consulta.

| #   | Decisão                                                                                      | Motivo                                                                                                 |
| --- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | SQL puro + `pg` + migrations próprias (sem ORM)                                              | Controle fino de transações, bloqueios, triggers e constraints, centrais ao projeto                    |
| 2   | Estoque = movimentações imutáveis + saldo por trigger                                        | Auditoria e consistência garantidas no banco, não só na aplicação                                      |
| 3   | Dinheiro em centavos inteiros                                                                | Evita erros de ponto flutuante                                                                         |
| 4   | `scrypt` nativo para senhas                                                                  | Sem dependência nativa (bcrypt/argon2) para simplificar o deploy                                       |
| 5   | JWT HS256 online; grant offline HMAC (derivado do mesmo segredo, verificado só no servidor)  | Sem dependência extra; cliente não precisa verificar assinatura (UX apenas) — ver nota                 |
| 6   | Componentes shadcn/ui copiados manualmente (Radix + cva)                                     | Mesmo resultado do CLI sem depender de rede/registry                                                   |
| 7   | Tailwind v4 via plugin Vite                                                                  | Sem arquivo de config; padrão atual do shadcn                                                          |
| 8   | `packages/shared` consumido como TS fonte (API empacotada com tsup)                          | Evita etapa de build do pacote em dev                                                                  |
| 9   | Testes de integração em PostgreSQL real                                                      | Regras de integridade dependem de triggers/constraints                                                 |
| 10  | Fatos financeiros imutáveis; correção por registro compensatório                             | Auditoria; estorno/devolução nunca editam vendas, pagamentos ou movimentos                             |
| 11  | Status de pagamento, recebido e saldo derivados em views                                     | Nada denormalizado, sem divergência possível                                                           |
| 12  | Idempotência por chave única + advisory lock + hash do payload                               | Reenvio nunca duplica; mesma chave com dados diferentes → 409                                          |
| 13  | Locks: estoque ordenado por variante, cliente e venda `for update`                           | Sem deadlock; limite de crédito, devoluções e cancelamentos serializados                               |
| 14  | Constraint triggers deferidos validam a venda no COMMIT                                      | Última barreira contra inconsistência mesmo com bug na aplicação                                       |
| 15  | Desconto por item em centavos; limite por papel em `role_discount_limits`                    | Rateio exato; política alterável só pelo admin                                                         |
| 16  | Estoque insuficiente bloqueia a venda online                                                 | "Venda física prevalece" fica para a sincronização offline (fase 8)                                    |
| 17  | Devolução: abate débito primeiro, reembolsa o restante exato                                 | Sem diferença de caixa; arredondamento acumulado soma o total da linha                                 |
| 18  | Caixa não duplica dinheiro: `payments.cash_session_id` classifica                            | Uma só fonte financeira; relatórios por modalidade sem contagem dupla                                  |
| 19  | Operação financeira exige caixa aberto do próprio operador (trigger)                         | Rastreia responsável; nada entra em caixa fechado ou alheio                                            |
| 20  | Estorno lançado no caixa de quem o executa; original intocado                                | Caixas fechados permanecem imutáveis; correção por compensação                                         |
| 21  | `cash_session_expected()` única + constraint trigger no fechamento                           | O esperado gravado sempre é a fórmula (só dinheiro físico)                                             |
| 22  | Recebimento de fiado = `debt_receipts` + `payments` (kind recebimento)                       | Saldo derivado dos pagamentos; estorno reverte todos os pagamentos do original                         |
| 23  | Vencimento opcional em `sales.due_date`, sem juros nem bloqueio                              | Regra de negócio definida; bloqueio/juros exigiriam decisão expressa                                   |
| 24  | E2E Playwright em `e2e/` (workspace próprio, fora do `pnpm test`)                            | Depende de servidores e banco; roda via `pnpm e2e` e no CI                                             |
| 25  | Relatórios derivados (nenhum total gravado), leitura em snapshot repeatable read             | Números consistentes entre si e com o caixa; sem divergência possível                                  |
| 26  | Faturamento (competência) separado de recebimento (caixa) e fiado em aberto                  | Evita confundir venda com dinheiro entrado                                                             |
| 27  | Cancelamentos/devoluções abatem o faturamento na data do evento                              | Períodos fechados não mudam retroativamente; soma de períodos fecha                                    |
| 28  | CSV com BOM, `;`, vírgula decimal e neutralização de fórmulas; exportação auditada           | Abre no Excel pt-BR sem risco de injeção; rastreia quem exportou                                       |
| 29  | Datas reais do calendário validadas (`isRealDate`)                                           | 30/02 não pode virar 500 nem rolar para março                                                          |
| 30  | Sync autenticada pelo grant; operações idempotentes por `operationId` + lock                 | JWT pode expirar offline; reenvio/concorrência nunca duplicam venda                                    |
| 31  | Venda física offline sempre aplicada; divergências viram conflito informativo                | Regra central do negócio; bloqueio só para desconto/crédito/autorização                                |
| 32  | Offline só para venda paga integralmente e sem cliente                                       | Fiado/crédito exigem validação do servidor (spec: operações que exigem confirmação)                    |
| 33  | Mesma chave `op:<uuid>` no envio online e na fila offline                                    | Queda durante o envio não duplica a venda                                                              |
| 34  | Operação offline carrega o caixa de origem; regularização auditada em caixa fechado          | Venda nunca é reatribuída em silêncio; sem duplicidade financeira (`regularization`)                   |
| 35  | Estoque → Nuvemshop por delta, nunca absoluto (absoluto só por decisão humana)               | Preserva edições legítimas feitas na loja; substitui a ideia inicial de saldo absoluto                 |
| 36  | Outbox por trigger em `stock_movements`                                                      | Impossível haver movimento sem fila; núcleo não conhece a Nuvemshop                                    |
| 37  | Pedido: buscar estado atual na API, não confiar no evento                                    | Duplicados/fora de ordem/atrasados convergem; baixa idempotente por item                               |
| 38  | Reconciliação exige 2 leituras iguais e sem itens em trânsito                                | Evita falso conflito por pedido que a loja já reservou e o PDV ainda não processou                     |
| 39  | Registro de webhooks e OAuth só por ação explícita do admin                                  | Nenhuma alteração automática na loja real                                                              |
| 40  | Envio de estoque em lote com base/delta gravados antes da chamada; retry resolve por leitura | `variation` não é idempotente: resposta perdida nunca gera aplicação dupla (ambíguo → `envio_incerto`) |
| 41  | `sem_estoque` só é baixado por decisão humana                                                | Evita baixa em dobro quando o estoque local é acertado por outro caminho                               |
| 42  | Dedupe de webhook só contra evento `pendente`                                                | Reentrega durante o processamento gera nova leitura do pedido                                          |

O acabamento visual das telas é centralizado nos componentes compartilhados e nos tokens CSS do frontend. As transições usam CSS e a preferência de movimento do sistema.

## 9. Riscos conhecidos

- Duplicidade/ordem de eventos offline (mitigação: `operationId`, `seq`, `dependsOn`).
- Venda física offline × pedido online simultâneo → estoque negativo temporário (regra: venda prevalece; pendência para o operador).
- Cold start da API e disponibilidade do Supabase afetando o processamento de webhooks e as filas.
- Limpeza de storage pelo navegador: mitigada com `navigator.storage.persist()`, mas sem garantia absoluta; operações pendentes devem ser sincronizadas o quanto antes.

## 10. Verificação operacional antes da produção

- Os skeletons usam os estados de carregamento do TanStack Query e o fallback das rotas carregadas sob demanda, com CSS do Tailwind e sem dependências adicionais. O layout autenticado mantém a navegação durante o carregamento das páginas.

- A demonstração local usa um banco novo `pdv_demo_*`. Após migrations e criação do administrador, execute `pnpm --filter @pdv/api exec tsx src/scripts/seed-demo.ts` com `NODE_ENV=production`. O seed registra catálogo, estoque, vendas e caixa pelas rotas da API.

- Configurar `VITE_API_URL` no build web, `CORS_ORIGINS`, `PUBLIC_API_URL` e `WEB_URL` na API. No projeto da API, configurar a conexão Supavisor em modo transação. Usar uma conexão direta para migrations executadas separadamente. Configurar a chamada do Supabase Cron com segredo compartilhado. Validar OAuth, webhooks e estoque em loja de homologação antes da ativação.
- O cliente aplica 8 segundos de timeout às chamadas JSON e 60 segundos às exportações. Falhas de transporte, indisponibilidade do gateway e respostas inesperadas do proxy acionam o estado offline. Vendas elegíveis reaproveitam o identificador da operação enviado à API.
- Monitorar `/health` (HTTP 200 com banco disponível), a idade do item mais antigo pendente na integração e os erros dos ciclos da Nuvemshop. Confirmar que os responsáveis recebem os alertas em homologação. Medir também a latência de inicialização da função da Vercel.
- Eventos `database.read` registram a espera pela conexão e a duração das consultas de saúde e catálogo separadamente, correlacionadas à requisição e à versão disponível no ambiente. A sonda do GitHub Actions guarda somente códigos HTTP e tempos por 14 dias.
- Na Vercel, os rewrites encaminham as requisições a `apps/api/api/handler.js`, uma função Node que inicializa e reutiliza a aplicação Fastify. O processo local usa `apps/api/src/local-server.ts` e a mesma fábrica da aplicação.
- O pool PostgreSQL usa a CA pública do Supabase para verificar o certificado e o hostname dos endpoints Supabase com `sslmode=verify-full` ou `sslmode=require`, quando a URL não fornece opções TLS próprias.
- Apontar CI e homologação para bancos descartáveis distintos. Rodar a suíte PostgreSQL e o E2E, depois medir p50, p95 e taxa de erros para busca de produto, venda e sincronização com catálogo representativo e carga concorrente. Conferir saldo, pagamentos e quantidade de vendas após reenvios.
- No PostgreSQL descartável do CI, os papéis `anon` e `authenticated` recebem privilégios por padrão para que o teste confirme sua revogação pelas migrations. O E2E usa pool de uma conexão para exercitar o limite da API serverless e inicia a API sem carregar o `.env` local, com a Nuvemshop desabilitada.
- Restaurar um backup do PostgreSQL em um banco isolado. Validar contagens de vendas, pagamentos e movimentações, comparar saldos e testar login e leitura de relatórios. Registrar tempo de recuperação e data do backup testado antes da virada.

## Timeouts do banco em runtime

A API e o worker limitam a aquisição de conexão e a espera por cada resultado SQL. Um timeout do driver dentro de uma transação descarta a conexão. Um erro PostgreSQL que permite rollback segue a recuperação transacional. A API registra a etapa e responde com HTTP 503 para timeouts reconhecidos. O cliente pode reenviar o lote de sincronização com os identificadores originais, inclusive quando parte do lote já foi confirmada.
