# Deploy do PDV com Supabase e Vercel

## Projetos e variáveis

Crie dois projetos Vercel no mesmo repositório e habilite acesso aos arquivos fora do Root Directory para resolver o workspace pnpm e `packages/shared`. Use Node.js 22 e mantenha as configurações de build padrão da plataforma. O projeto comercial da loja requer um plano que permita uso comercial. O [Vercel Hobby é restrito a uso pessoal não comercial](https://vercel.com/docs/plans/hobby).

| Projeto | Root Directory | Configuração                                                                                                         |
| ------- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| API     | `apps/api`     | Preset Other com a função Node `api/handler.js` e runtime compilado. O build executa `pnpm typecheck && pnpm build`. |
| PWA     | `apps/web`     | Vite, saída `dist`, fallback SPA e revalidação do service worker.                                                    |

- Na API, configure `DATABASE_URL` usando a URI Supavisor em **Transaction mode**, com `sslmode=verify-full`, e defina `DATABASE_POOL_MAX=1`. A API usa a CA pública do Supabase para verificar o certificado e o hostname. Escolha uma região da Vercel próxima do banco.
- Defina `JWT_SECRET`, `CORS_ORIGINS` com a origem HTTPS da PWA, `PUBLIC_API_URL` com a origem HTTPS da API e `WEB_URL` com o endereço da PWA.
- Quando for homologar a integração, configure `NUVEMSHOP_APP_ID`, `NUVEMSHOP_CLIENT_SECRET`, `NUVEMSHOP_USER_AGENT` e `INTEGRATION_ENCRYPTION_KEY`. Mantenha a chave de cifragem estável e protegida. No projeto web, configure somente `VITE_API_URL` e `VITE_STORE_NAME`.
- Use credenciais do ambiente de teste em previews. Reserve os segredos e a URI do banco da loja para o ambiente Production.

## Banco e migrations

De um ambiente controlado, configure `DATABASE_URL_MIGRATIONS` com a URI direta do Supabase e SSL. Execute `pnpm db:migrate` antes de promover a aplicação. O migration runner mantém um lock de sessão durante a execução. O pooler em modo transação serve às requisições da API, enquanto a conexão direta mantém o lock no mesmo backend PostgreSQL. Se o executor não alcançar o endpoint direto, providencie conectividade IPv6 ou valide a URI do pooler em modo sessão antes de usá-la para migrations.

O backend usa a conexão PostgreSQL e a autenticação própria. A migration 008 habilita RLS nas tabelas do PDV e revoga acesso a elas e à view de vendas por `anon`, `authenticated` e `PUBLIC`. Desative a Data API do projeto se ela não for usada. Em migrations futuras, proteja as tabelas e views ao criá-las. Para provisionar o primeiro admin, use `pnpm --filter @pdv/api create-admin` com as variáveis `ADMIN_*` em um ambiente controlado.

## Cron da Nuvemshop

1. Defina `CRON_SECRET` na API com um valor aleatório de pelo menos 32 caracteres sem espaços.
2. Habilite Supabase Cron (`pg_cron`) e `pg_net`. No Vault, crie os segredos `pdv_api_url` com a origem HTTPS da API e `pdv_cron_secret` com o mesmo valor de `CRON_SECRET`.
3. Depois de verificar o endpoint com uma chamada autorizada em homologação, agende o ciclo.

```sql
select cron.schedule('pdv-nuvemshop', '* * * * *', $job$
  select net.http_post(
    url := rtrim(url.decrypted_secret, '/') || '/internal/cron/nuvemshop',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || secret.decrypted_secret,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  )
  from vault.decrypted_secrets as url
  cross join vault.decrypted_secrets as secret
  where url.name = 'pdv_api_url' and secret.name = 'pdv_cron_secret';
$job$);
```

Confira a execução do job no Supabase e os resultados HTTP nos logs da API. O sucesso do job indica que a requisição foi enfileirada. Para pausar ou rotacionar o segredo, execute `select cron.unschedule('pdv-nuvemshop');`, atualize a Vercel e o Vault, valide o novo segredo e reagende. Restrinja acesso ao Vault e aos objetos do `pg_net`, que recebem o header de autenticação.

Se uma função for interrompida depois de reservar eventos, outro ciclo pode retomá-los após a expiração da reserva de cinco minutos. Valide a duração dos ciclos e o atraso das filas com volume representativo antes de ativar o cron da loja.

## Homologação e virada

- Teste `/health`, login, venda e baixa de estoque, recarga offline, sincronização e retomada após perda da resposta de uma venda gravada.
- Use uma loja Nuvemshop de teste para validar OAuth, webhooks, ciclo agendado e alertas para filas atrasadas. Meça latência da API, inicialização da função e tempo do ciclo com carga representativa.

## Monitoramento e diagnóstico

- A API e o worker usam `DATABASE_CONNECTION_TIMEOUT_MS` (4.000 ms) por aquisição do pool e `DATABASE_QUERY_TIMEOUT_MS` (7.000 ms) por consulta. São limites por etapa, inclusive em rotas que executam várias consultas. Em caso de HTTP 503, procure `database.timeout` com o campo `stage` igual a `connection` ou `query`. Se o driver parar de aguardar o SQL, a conexão é descartada. Um timeout durante o commit pode deixar o resultado incerto para o cliente, que deve repetir a operação com a chave original.

- O workflow Monitor do PDV roda a cada 15 minutos quando está na branch padrão. Verifica o login público e o `/health`. Com os secrets `PDV_MONITOR_EMAIL` e `PDV_MONITOR_PASSWORD`, também verifica autenticação, catálogo e busca do PDV com uma conta dedicada autorizada. Uma falha HTTP, resposta incompatível ou duração acima de 3 segundos falha o job. Habilite as notificações de falhas do Actions para os responsáveis e confirme a entrega com uma falha controlada.
- Os relatórios da sonda ficam no Actions por 14 dias. A retenção dos logs completos da função depende do plano da Vercel. Para incidentes, correlacione horário, rota, `reqId`, deploy e eventos `database.read`. Esses eventos incluem `poolWaitMs` e `queryMs` para saúde, listagem e busca do PDV.
- Rode `node scripts/check-deployment.mjs` com `PDV_WEB_URL` e `PDV_API_URL` apontando para a homologação antes de promover. Use o cenário de caixa, venda e baixa de estoque em um banco descartável. Em homologação com catálogo representativo, repita solicitações concorrentes e compare p95 da resposta, fila do pool e duração SQL antes de alterar o tamanho do pool.
- Restaure um backup em banco isolado e valide vendas, pagamentos e estoque. Para rollback da aplicação, pause o cron quando necessário e promova o deploy anterior somente se ele for compatível com o schema atual. Corrija migrations aplicadas com uma nova migration.
