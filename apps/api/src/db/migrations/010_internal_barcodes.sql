alter table product_variants
  add column barcode_generated boolean not null default false,
  add constraint product_variants_generated_barcode_present
    check (not barcode_generated or (barcode is not null and barcode ~ '^LH[0-9]{10}$'));

create sequence catalog_barcode_seq as bigint maxvalue 9999999999 no cycle;

create function protect_generated_barcode() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.barcode_generated and
     (new.barcode is distinct from old.barcode or not new.barcode_generated) then
    raise check_violation using
      message = 'O código de barras interno é permanente',
      constraint = 'product_variants_generated_barcode_immutable';
  end if;
  return new;
end;
$$;

create trigger product_variants_protect_generated_barcode
before update of barcode, barcode_generated on product_variants
for each row execute function protect_generated_barcode();
