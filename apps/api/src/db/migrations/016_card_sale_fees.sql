create table public.card_fee_settings (
  singleton boolean primary key default true check (singleton),
  debit_bp integer check (debit_bp between 0 and 10000),
  credit_bp integer check (credit_bp between 0 and 10000),
  updated_by uuid not null references public.users (id)
);
alter table public.card_fee_settings enable row level security;
revoke all privileges on table public.card_fee_settings from public;
do $$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all privileges on table public.card_fee_settings from %I', role_name);
    end if;
  end loop;
end $$;

alter table public.sales
  add column card_fee_cents integer not null default 0 check (card_fee_cents >= 0),
  drop constraint sales_totals_ck,
  add constraint sales_totals_ck check (
    discount_cents <= subtotal_cents
    and total_cents = subtotal_cents - discount_cents + card_fee_cents
  );
create trigger sales_card_fee_immutable before update of card_fee_cents on public.sales
  for each row when (old.card_fee_cents is distinct from new.card_fee_cents)
  execute function public.forbid_mutation();

alter table public.sale_items
  add column card_fee_cents integer not null default 0 check (card_fee_cents >= 0),
  drop constraint sale_items_line_ck,
  add constraint sale_items_line_ck check (
    quantity::bigint * unit_price_cents <= 1000000000
    and discount_cents <= quantity * unit_price_cents
    and line_total_cents = quantity * unit_price_cents - discount_cents + card_fee_cents
  );

-- Congela as taxas autorizadas no primeiro processamento, inclusive para aprovação posterior.
alter table public.sync_operations add column card_fee_rates jsonb;
