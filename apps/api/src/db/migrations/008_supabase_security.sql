-- A API usa a conexão PostgreSQL do backend. A Data API não recebe policies.
alter table public.schema_migrations enable row level security;
alter table public.users enable row level security;
alter table public.audit_log enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.stock_batches enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_levels enable row level security;
alter table public.role_discount_limits enable row level security;
alter table public.customers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_returns enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.payments enable row level security;
alter table public.cash_sessions enable row level security;
alter table public.cash_movements enable row level security;
alter table public.debt_receipts enable row level security;
alter table public.devices enable row level security;
alter table public.sync_operations enable row level security;
alter table public.sync_conflicts enable row level security;
alter table public.cash_regularizations enable row level security;
alter table public.integration_connections enable row level security;
alter table public.integration_oauth_states enable row level security;
alter table public.external_catalog_cache enable row level security;
alter table public.external_variant_links enable row level security;
alter table public.integration_events enable row level security;
alter table public.online_orders enable row level security;
alter table public.online_order_items enable row level security;
alter table public.integration_issues enable row level security;
alter table public.integration_outbox enable row level security;
alter view public.sale_summary set (security_invoker = true);

-- Views também precisam perder acesso: uma view pode executar como seu proprietário.
do $$
declare
  role_name text;
  relations constant text[] := array[
    'schema_migrations',
    'users',
    'audit_log',
    'categories',
    'products',
    'product_variants',
    'stock_batches',
    'stock_movements',
    'stock_levels',
    'role_discount_limits',
    'customers',
    'sales',
    'sale_items',
    'sale_returns',
    'sale_return_items',
    'payments',
    'cash_sessions',
    'cash_movements',
    'debt_receipts',
    'devices',
    'sync_operations',
    'sync_conflicts',
    'cash_regularizations',
    'integration_connections',
    'integration_oauth_states',
    'external_catalog_cache',
    'external_variant_links',
    'integration_events',
    'online_orders',
    'online_order_items',
    'integration_issues',
    'integration_outbox',
    'sale_summary'
  ];
  relation_name text;
begin
  foreach relation_name in array relations loop
    execute format('revoke all privileges on table public.%I from public', relation_name);
    foreach role_name in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = role_name) then
        execute format('revoke all privileges on table public.%I from %I', relation_name, role_name);
      end if;
    end loop;
  end loop;
end $$;
