-- A Function pode encerrar depois de reservar eventos, antes de atualizar a fila.
alter table public.integration_events add column processing_token uuid;

create index integration_events_processing_due_idx
  on public.integration_events (next_attempt_at) where status = 'processando';
