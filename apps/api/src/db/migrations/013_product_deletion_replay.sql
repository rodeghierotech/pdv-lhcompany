-- A auditoria retém a chave de criação depois da exclusão do cadastro.
create index audit_log_deleted_product_creation_key_idx
  on public.audit_log ((payload ->> 'idempotencyKey'))
  where action = 'product.delete';
