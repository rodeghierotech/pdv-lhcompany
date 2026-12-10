-- Só a projeção vazia acompanha a exclusão. As referências de histórico mantêm RESTRICT.
alter table public.stock_levels
  drop constraint stock_levels_variant_id_fkey,
  add constraint stock_levels_variant_id_fkey
    foreign key (variant_id) references public.product_variants (id) on delete cascade;

create or replace function public.guard_stock_levels() returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() < 2 then
    raise exception 'stock_levels é derivado de stock_movements e não pode ser alterado diretamente'
      using errcode = 'restrict_violation';
  end if;
  if tg_op = 'DELETE' then
    if old.quantity <> 0 then
      raise restrict_violation using
        message = 'Somente a projeção vazia de estoque pode ser excluída',
        constraint = 'stock_levels_nonzero_delete';
    end if;
    return old;
  end if;
  return new;
end $$;
