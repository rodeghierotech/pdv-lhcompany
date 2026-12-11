create table public.recurring_expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null check (length(trim(description)) between 3 and 200),
  amount_cents integer not null check (amount_cents between 1 and 1000000000),
  due_day integer not null check (due_day between 1 and 31),
  start_month date not null check (extract(day from start_month) = 1),
  idempotency_key text not null unique,
  request_hash text not null,
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now()
);
alter table public.recurring_expenses enable row level security;
revoke all privileges on table public.recurring_expenses from public;
do $$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all privileges on table public.recurring_expenses from %I', role_name);
    end if;
  end loop;
end $$;
create trigger recurring_expenses_immutable before update or delete on public.recurring_expenses
  for each row execute function public.forbid_mutation();

alter table public.cash_movements
  add column payment_method text not null default 'dinheiro'
    check (payment_method in ('dinheiro', 'pix', 'debito', 'credito')),
  add column recurring_expense_id uuid references public.recurring_expenses (id) on delete restrict,
  add column expense_month date,
  add column replaces_expense_movement_id uuid references public.cash_movements (id) on delete restrict,
  add constraint cash_movement_expense_month_ck check (
    (recurring_expense_id is null and expense_month is null and replaces_expense_movement_id is null)
    or (kind = 'despesa' and recurring_expense_id is not null and expense_month is not null
        and extract(day from expense_month) = 1)
  ),
  add constraint cash_movement_method_ck check (kind in ('despesa', 'estorno') or payment_method = 'dinheiro');

create unique index cash_movements_expense_first_payment_uq
  on public.cash_movements (recurring_expense_id, expense_month)
  where recurring_expense_id is not null and replaces_expense_movement_id is null;
create unique index cash_movements_expense_repayment_uq
  on public.cash_movements (replaces_expense_movement_id)
  where replaces_expense_movement_id is not null;
create index cash_movements_expense_period_idx
  on public.cash_movements (recurring_expense_id, expense_month)
  where recurring_expense_id is not null;

create or replace function public.check_cash_movement() returns trigger language plpgsql as $$
declare
  original cash_movements%rowtype;
  schedule recurring_expenses%rowtype;
begin
  perform assert_open_session(new.session_id, new.created_by);
  if new.kind = 'estorno' then
    select * into original from cash_movements where id = new.reverses_movement_id;
    if not found or original.kind = 'estorno' or original.amount_cents <> new.amount_cents
       or original.direction = new.direction or original.payment_method <> new.payment_method then
      raise exception 'cash_integrity: estorno de movimento inválido' using errcode = 'check_violation';
    end if;
  elsif (new.kind = 'suprimento') <> (new.direction = 'entrada') then
    raise exception 'cash_integrity: sentido incompatível com o tipo' using errcode = 'check_violation';
  end if;

  if new.recurring_expense_id is not null then
    select * into schedule from recurring_expenses where id = new.recurring_expense_id;
    if not found or new.expense_month < schedule.start_month
       or new.expense_month > date_trunc('month', now() at time zone 'America/Sao_Paulo')::date
       or new.amount_cents <> schedule.amount_cents then
      raise exception 'Despesa mensal ou competência inválida' using errcode = 'check_violation';
    end if;
    if new.replaces_expense_movement_id is not null and not exists (
      select 1 from cash_movements previous
      join cash_movements reversal on reversal.reverses_movement_id = previous.id
      where previous.id = new.replaces_expense_movement_id
        and previous.recurring_expense_id = new.recurring_expense_id
        and previous.expense_month = new.expense_month
    ) then
      raise exception 'O pagamento mensal anterior precisa estar estornado' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;

create or replace function public.cash_session_expected(p_session uuid) returns integer language sql stable as $$
  select (
    s.opening_cents
    + coalesce((select sum(case pm.kind when 'recebimento' then pm.amount_cents else -pm.amount_cents end)
                from payments pm
                where pm.cash_session_id = s.id and pm.method = 'dinheiro' and not pm.regularization), 0)
    + coalesce((select sum(case m.direction when 'entrada' then m.amount_cents else -m.amount_cents end)
                from cash_movements m where m.session_id = s.id and m.payment_method = 'dinheiro'), 0)
  )::integer
  from cash_sessions s where s.id = p_session
$$;
