-- Compra directa: la OC se puede emitir sin proveedor (era opcional antes de las OC por proveedor).
create or replace function public.issue_order(
  p_order_id uuid,
  p_po_number text default null,
  p_is_service boolean default false,
  p_provider_id uuid default null,
  p_note text default null
)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_provider providers;
  v_new_status sic_status;
  v_note text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede emitir la orden de compra';
  end if;

  select * into v_order from sic_orders where id = p_order_id;
  if v_order is null then raise exception 'Orden de compra no encontrada'; end if;
  select * into v_sic from sics where id = v_order.sic_id for update;
  select * into v_order from sic_orders where id = p_order_id for update;

  if v_sic.status not in ('aprobada', 'orden_emitida') then
    raise exception 'La SIC no está aprobada';
  end if;
  if v_order.status <> 'pendiente' then
    raise exception 'Esta orden de compra ya fue emitida';
  end if;

  -- El proveedor se puede completar al emitir (OC creadas antes de este cambio, sin proveedor).
  if p_provider_id is not null and p_provider_id is distinct from v_order.provider_id then
    if v_order.provider_id is not null then
      raise exception 'El proveedor de esta OC se eligió en la cotización';
    end if;
    select * into v_provider from providers where id = p_provider_id;
    if v_provider is null then raise exception 'Proveedor no encontrado'; end if;
    if not v_provider.active then raise exception 'El proveedor está archivado'; end if;
    if exists (select 1 from sic_orders where sic_id = v_sic.id and provider_id = p_provider_id and id <> p_order_id) then
      raise exception 'Ese proveedor ya tiene otra OC en esta SIC';
    end if;
    v_order.provider_id := p_provider_id;
  end if;
  -- En compra directa el proveedor sigue siendo opcional, como antes de las OC por proveedor.
  if v_order.provider_id is null and v_sic.purchase_type <> 'directa' then
    raise exception 'Elegí el proveedor de la orden de compra';
  end if;
  select * into v_provider from providers where id = v_order.provider_id;

  update sic_orders
  set status = 'emitida', provider_id = v_order.provider_id,
      po_number = coalesce(nullif(btrim(coalesce(p_po_number, '')), ''), po_number),
      is_service = coalesce(p_is_service, false), issued_at = now()
  where id = p_order_id
  returning * into v_order;

  v_new_status := case when v_sic.status = 'aprobada' then 'orden_emitida' else v_sic.status end;
  update sics set status = v_new_status, updated_at = now() where id = v_sic.id;
  perform sic_orders_sync(v_sic.id);

  v_note := 'OC ' || coalesce(v_order.po_number || ' ', '')
    || case when v_provider.name is not null then 'emitida a ' || v_provider.name else 'emitida' end
    || case when v_order.is_service then '. Es un servicio: la recepción la registra Compras' else '' end;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (v_sic.id, auth.uid(), v_sic.status, v_new_status, v_note);

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$$;
