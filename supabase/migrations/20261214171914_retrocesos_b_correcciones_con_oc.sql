-- Retrocesos, bloque B: corregir con la OC emitida. No se borra nada: se registra el contra-movimiento.
--   * correct_delivery: baja lo recibido cuando se cargó de más o en el artículo equivocado.
--   * correct_order: corrige el número de una OC emitida sin recepción.
--   * delete_sic_file: el borrado de documentos (OC, remito, factura, certificado, otro) queda en el historial,
--     y el PDF de una OC emitida sin recepción se puede reemplazar.
--     Cotizaciones, comparaciones y referencias son borradores de la etapa de pedido y cotización: no dejan evento.

create or replace function public.correct_delivery(p_sic_id uuid, p_items jsonb, p_note text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_sic sics;
  v_item jsonb;
  v_row sic_items;
  v_new numeric;
  v_text text := '';
  v_count int := 0;
  v_all_complete boolean;
  v_new_status sic_status;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede corregir una recepción';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá por qué se corrige la recepción';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status not in ('orden_emitida', 'recibida') then
    raise exception 'La recepción se corrige con la OC emitida o recibida, antes de cerrar la SIC';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Indicá al menos un artículo a corregir';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_new := nullif(v_item->>'received_quantity', '')::numeric;
    select * into v_row from sic_items
    where id = (v_item->>'item_id')::uuid and sic_id = p_sic_id and review_status = 'activo'
    for update;
    if v_row is null then raise exception 'Artículo no encontrado en esta SIC'; end if;
    if v_new is null or v_new < 0 then
      raise exception 'Cantidad inválida en "%"', v_row.description;
    end if;
    if v_new > v_row.received_quantity then
      raise exception 'En "%" solo se puede bajar lo recibido (hoy %). Lo que llegó de más se carga como recepción',
        v_row.description, v_row.received_quantity;
    end if;
    if v_new = v_row.received_quantity then continue; end if;

    update sic_items set received_quantity = v_new where id = v_row.id;
    v_count := v_count + 1;
    v_text := v_text || case when v_count > 1 then '; ' else '' end
      || v_row.description || ': ' || v_row.received_quantity::text || ' → ' || v_new::text;
  end loop;

  if v_count = 0 then raise exception 'No hay cambios en las cantidades recibidas'; end if;

  -- Las OC que vuelven a tener algo pendiente se reabren.
  update sic_orders o set status = 'emitida'
  where o.sic_id = p_sic_id and o.status = 'recibida'
    and exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo'
                and i.received_quantity + i.cancelled_quantity < i.quantity);
  perform sic_orders_sync(p_sic_id);

  select bool_and(received_quantity + cancelled_quantity >= quantity) into v_all_complete
  from sic_items where sic_id = p_sic_id and review_status = 'activo';
  v_new_status := case when v_all_complete then v_sic.status else 'orden_emitida' end;

  update sics set status = v_new_status, updated_at = now() where id = p_sic_id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (p_sic_id, v_uid, v_sic.status, v_new_status,
          'Recepción corregida — ' || v_text || '. ' || btrim(p_note), 'correccion');

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

create or replace function public.correct_order(p_order_id uuid, p_po_number text, p_note text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_new text := nullif(btrim(coalesce(p_po_number, '')), '');
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede corregir la orden de compra';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá por qué se corrige la orden de compra';
  end if;
  if v_new is null then raise exception 'Cargá el número correcto de la OC'; end if;

  select * into v_order from sic_orders where id = p_order_id;
  if v_order is null then raise exception 'Orden de compra no encontrada'; end if;
  select * into v_sic from sics where id = v_order.sic_id for update;
  select * into v_order from sic_orders where id = p_order_id for update;
  if v_order.status <> 'emitida' then
    raise exception 'Solo se corrige una OC emitida';
  end if;
  if exists (select 1 from sic_items where order_id = p_order_id and received_quantity > 0) then
    raise exception 'La OC ya tiene recepción: no se puede corregir';
  end if;
  if v_new is not distinct from v_order.po_number then
    raise exception 'El número es el mismo';
  end if;

  update sic_orders set po_number = v_new where id = p_order_id;
  perform sic_orders_sync(v_sic.id);
  update sics set updated_at = now() where id = v_sic.id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (v_sic.id, auth.uid(), v_sic.status, v_sic.status,
          'Número de OC corregido: ' || coalesce(v_order.po_number, 'sin número') || ' → ' || v_new || '. ' || btrim(p_note),
          'correccion');

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$function$;

create or replace function public.delete_sic_file(p_file_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role user_role;
  v_file sic_files;
  v_sic sics;
  v_order_status text;
  v_label text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null then raise exception 'Usuario no habilitado'; end if;
  select * into v_file from sic_files where id = p_file_id;
  if v_file is null then raise exception 'Archivo no encontrado'; end if;
  select * into v_sic from sics where id = v_file.sic_id;
  select status into v_order_status from sic_orders where id = v_file.order_id;
  if v_file.file_type in ('cotizacion','comparacion') then
    if v_role not in ('compras','admin') or v_sic.status not in ('enviada', 'cotizando') then
      raise exception 'No se puede eliminar este archivo en el estado actual';
    end if;
  elsif v_file.file_type = 'orden_compra' then
    -- Antes de emitir, o para reemplazar el PDF de una OC emitida que todavía no tiene recepción.
    if v_role not in ('compras','admin')
       or not (v_sic.status = 'aprobada'
               or (v_order_status = 'pendiente' and v_sic.status = 'orden_emitida')
               or (v_sic.status = 'orden_emitida' and v_order_status = 'emitida'
                   and not exists (select 1 from sic_items i where i.order_id = v_file.order_id and i.received_quantity > 0))
               or (v_sic.status = 'orden_emitida' and v_file.order_id is null
                   and not exists (select 1 from sic_items i where i.sic_id = v_sic.id and i.received_quantity > 0))) then
      raise exception 'No se puede eliminar este archivo en el estado actual';
    end if;
  elsif v_file.file_type = 'remito' then
    if v_role not in ('panol','compras','admin') or v_sic.status <> 'orden_emitida'
       or (v_role = 'panol' and v_sic.is_service) then
      raise exception 'No se puede eliminar este archivo en el estado actual';
    end if;
  elsif v_file.file_type = 'factura' then
    if v_sic.status not in ('orden_emitida', 'recibida') or v_role not in ('compras','admin') then
      raise exception 'No se puede eliminar este archivo en el estado actual';
    end if;
  elsif v_file.file_type = 'referencia' then
    if v_role <> 'admin' and (v_sic.requester_id is distinct from auth.uid() or v_sic.status not in ('enviada','en_observacion','pendiente_aprobacion_jefe')) then
      raise exception 'No se puede eliminar este archivo en el estado actual';
    end if;
  else
    if v_role <> 'admin' then raise exception 'No tenés permiso para eliminar este archivo'; end if;
  end if;
  delete from sic_files where id = p_file_id;

  -- Rastro de los documentos que respaldan la compra.
  if v_file.file_type not in ('cotizacion', 'comparacion', 'referencia') then
    v_label := case v_file.file_type
      when 'orden_compra' then 'Orden de compra'
      when 'remito' then 'Remito'
      when 'factura' then 'Factura'
      when 'certificado_calidad' then 'Certificado de calidad'
      else 'Archivo' end;
    insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
    values (v_sic.id, auth.uid(), v_sic.status, v_sic.status,
            'Archivo eliminado: ' || v_label || ' · ' || coalesce(v_file.file_name, 'sin nombre'), 'archivo');
  end if;
end;
$function$;

revoke all on function public.correct_delivery(uuid, jsonb, text) from public, anon;
revoke all on function public.correct_order(uuid, text, text) from public, anon;
grant execute on function public.correct_delivery(uuid, jsonb, text) to authenticated;
grant execute on function public.correct_order(uuid, text, text) to authenticated;
