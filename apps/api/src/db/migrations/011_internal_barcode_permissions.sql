revoke all privileges on sequence public.catalog_barcode_seq from public;
revoke execute on function public.protect_generated_barcode() from public;

do $$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format(
        'revoke all privileges on sequence public.catalog_barcode_seq from %I',
        role_name
      );
      execute format(
        'revoke execute on function public.protect_generated_barcode() from %I',
        role_name
      );
    end if;
  end loop;
end $$;
