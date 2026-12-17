-- O custo original e as alocações históricas permanecem imutáveis.
create table public.stock_lot_cost_corrections (
  batch_id uuid primary key references public.stock_batches(id),
  unit_cost_cents integer not null check (unit_cost_cents > 0),
  created_at timestamptz not null default now()
);

create trigger stock_lot_cost_corrections_immutable before update or delete
  on public.stock_lot_cost_corrections for each row execute function public.forbid_mutation();

alter table public.stock_lot_cost_corrections enable row level security;
revoke all on public.stock_lot_cost_corrections from public;
do $$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on public.stock_lot_cost_corrections from %I', role_name);
    end if;
  end loop;
end $$;

create or replace view public.stock_lot_balances with (security_invoker = true) as
select b.id as batch_id, b.variant_id,
       (coalesce(b.opening_balance, 0) + coalesce(a.delta, 0))::integer as balance,
       coalesce(c.unit_cost_cents, b.unit_cost_cents) as unit_cost_cents
from public.stock_batches b left join lateral (
  select sum(quantity_delta) as delta from public.stock_lot_allocations where batch_id = b.id
) a on true
left join public.stock_lot_cost_corrections c on c.batch_id = b.id
where b.lot_code is not null;

-- O saldo geral já foi travado pela trigger stock_movements_apply, que roda antes desta.
create or replace function public.apply_stock_lots() returns trigger language plpgsql as $$
declare
  origin_id uuid := coalesce(new.reverses_movement_id, new.lot_origin_movement_id);
  return_item uuid;
  remaining integer := abs(new.quantity_delta);
  taken integer;
  returned integer;
  used_before integer;
  covered integer;
  selected uuid;
  allow_short boolean;
  lot record;
begin
  if new.lot_origin_movement_id is not null and not exists (
    select 1 from stock_movements original where original.id = new.lot_origin_movement_id
      and original.variant_id = new.variant_id and original.type = 'pedido_online'
      and new.type = 'estorno_pedido_online' and original.quantity_delta = -new.quantity_delta
  ) then
    raise check_violation using message = 'Origem de reposição de lote inválida', constraint = 'stock_lot_invalid';
  end if;
  if new.sale_return_item_id is not null then
    select ri.sale_item_id, m.id into return_item, origin_id
    from sale_return_items ri join stock_movements m on m.sale_item_id = ri.sale_item_id
    where ri.id = new.sale_return_item_id and m.type = 'venda';
  end if;

  if origin_id is not null then
    for lot in
      select a.*, b.received_at from stock_lot_allocations a join stock_batches b on b.id = a.batch_id
      where a.movement_id = origin_id order by b.received_at, b.lot_code
    loop
      if return_item is null then
        if new.quantity_delta < 0 and
           (select balance from stock_lot_balances where batch_id = lot.batch_id) < abs(lot.quantity_delta) then
          raise check_violation using message = 'Saldo insuficiente no lote original', constraint = 'stock_lot_short';
        end if;
        insert into stock_lot_allocations values
          (new.id, lot.batch_id, -lot.quantity_delta, lot.cost_cents);
        remaining := remaining - abs(lot.quantity_delta);
      else
        select coalesce(sum(a.quantity_delta), 0)::int into returned
        from stock_lot_allocations a join stock_movements m on m.id = a.movement_id
        join sale_return_items ri on ri.id = m.sale_return_item_id
        where a.batch_id = lot.batch_id and ri.sale_item_id = return_item;
        taken := least(remaining, -lot.quantity_delta - returned);
        if taken > 0 then
          insert into stock_lot_allocations values
            (new.id, lot.batch_id, taken,
             (lot.cost_cents / -lot.quantity_delta) * taken +
             (lot.cost_cents % -lot.quantity_delta) * (returned + taken) / -lot.quantity_delta -
             (lot.cost_cents % -lot.quantity_delta) * returned / -lot.quantity_delta);
          remaining := remaining - taken;
        end if;
      end if;
      exit when remaining = 0;
    end loop;
    if remaining = 0 then return new; end if;
  end if;

  if new.batch_id is not null and not exists (
    select 1 from stock_batches where id = new.batch_id and variant_id = new.variant_id and lot_code is not null
  ) then
    raise check_violation using message = 'Lote inválido para esta variante', constraint = 'stock_lot_invalid';
  end if;

  if new.quantity_delta > 0 then
    selected := new.batch_id;
    if selected is null then
      insert into stock_batches (variant_id, quantity, unit_cost_cents, note, created_by)
      select id, remaining, cost_cents, new.reason, new.actor_id from product_variants where id = new.variant_id
      returning id into selected;
    end if;
    insert into stock_lot_allocations
    select new.id, id, remaining, remaining::bigint * unit_cost_cents + freight_cents
    from stock_batches where id = selected;
    return new;
  end if;

  allow_short := new.batch_id is null or exists (
    select 1 from sale_items i join sales s on s.id = i.sale_id
    where i.id = new.sale_item_id and s.origin = 'offline'
  );
  for lot in
    select b.*, s.balance, s.unit_cost_cents as effective_unit_cost_cents from stock_batches b join stock_lot_balances s on s.batch_id = b.id
    where b.variant_id = new.variant_id and (new.batch_id is null or b.id = new.batch_id)
      and s.balance > 0
    order by b.received_at, b.lot_code
  loop
    covered := least(remaining, lot.balance);
    taken := case when new.batch_id is not null and allow_short then remaining else covered end;
    used_before := greatest(0, lot.quantity - lot.balance);
    insert into stock_lot_allocations values
      (new.id, lot.id, -taken, taken::bigint * lot.effective_unit_cost_cents +
       lot.freight_cents::bigint * least(lot.quantity, used_before + covered) / lot.quantity -
       lot.freight_cents::bigint * least(lot.quantity, used_before) / lot.quantity);
    remaining := remaining - taken;
    exit when remaining = 0;
  end loop;

  if remaining > 0 then
    if not allow_short then
      raise check_violation using message = 'Saldo insuficiente no lote', constraint = 'stock_lot_short';
    end if;
    -- A venda offline prevalece e mantém o lote mesmo se houver divergência no saldo.
    selected := new.batch_id;
    if selected is null then
      insert into stock_batches (variant_id, quantity, unit_cost_cents, note, opening_balance)
      select id, 1, cost_cents, 'Conciliação de estoque', 0 from product_variants where id = new.variant_id
      returning id into selected;
    end if;
    insert into stock_lot_allocations
    select new.id, batch_id, -remaining, remaining::bigint * unit_cost_cents
    from stock_lot_balances where batch_id = selected;
  end if;
  return new;
end $$;

