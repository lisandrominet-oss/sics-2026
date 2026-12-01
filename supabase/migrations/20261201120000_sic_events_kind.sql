-- Tipo de evento en el recorrido de la SIC (sic_events.kind).
-- Hasta ahora el título de cada evento salía de `to_status`: una recepción parcial se veía como otra
-- "Orden de compra emitida", y si Pañol escribía un comentario se perdía la pista de qué fue.
--
-- En vez de reescribir cada RPC, un trigger asigna el tipo al insertar. Los eventos sin cambio de estado
-- salen de textos fijos de las propias RPC (verificado contra las funciones vigentes el 2026-12-01):
--   register_shortfall              → 'Faltante del proveedor — …' (también cuando pasa a recibida)
--   set_sic_current_account_amount  → 'Monto cargado…'
--   set_sic_project_node            → 'Ítem de obra: …'
--   record_delivery (parcial)       → orden_emitida → orden_emitida con el comentario libre de quien recibe
--   update_sic_details (sin cambio) → 'Editada por el solicitante'
-- Una RPC futura puede pasar `kind` explícito: el trigger solo completa cuando viene vacío.

alter table public.sic_events add column if not exists kind text;

create or replace function public.sic_event_kind(p_from public.sic_status, p_to public.sic_status, p_note text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_from is null then 'creada'
    when coalesce(p_note, '') like 'Faltante del proveedor%' then 'faltante'
    when p_from = p_to and coalesce(p_note, '') like 'Monto cargado%' then 'monto'
    when p_from = p_to and coalesce(p_note, '') like 'Ítem de obra:%' then 'obra'
    when p_from = p_to and p_from = 'orden_emitida' then 'recepcion_parcial'
    when p_from = p_to then 'edicion'
    else 'estado'
  end;
$$;

create or replace function public.sic_events_set_kind()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.kind is null then
    new.kind := public.sic_event_kind(new.from_status, new.to_status, new.note);
  end if;
  return new;
end;
$$;

revoke execute on function public.sic_events_set_kind() from public, anon, authenticated;

drop trigger if exists sic_events_set_kind on public.sic_events;
create trigger sic_events_set_kind
  before insert on public.sic_events
  for each row execute function public.sic_events_set_kind();

-- Eventos existentes.
update public.sic_events set kind = public.sic_event_kind(from_status, to_status, note) where kind is null;

alter table public.sic_events alter column kind set not null;
alter table public.sic_events drop constraint if exists sic_events_kind_check;
alter table public.sic_events add constraint sic_events_kind_check
  check (kind in ('creada', 'estado', 'recepcion_parcial', 'faltante', 'monto', 'obra', 'edicion'));
