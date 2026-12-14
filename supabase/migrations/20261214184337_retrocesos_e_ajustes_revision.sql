-- Retrocesos, bloque E: ajustes de la revisión (revisor-sics) sobre los bloques A–D.
--   1. El solicitante que valida una OC nueva ve también sus cotizaciones (no solo el monto).
--   2. Con la OC emitida, las cotizaciones sin vincular solo se borran mientras hay artículos por re-adjudicar.
--   3. Una OC por validar y otra por aprobar a la vez: pending_order_step = 'ambos' (antes ganaba Gerencia y
--      el solicitante perdía la OC de su bandeja). Montos y cotizaciones se habilitan por OC por_validar.
--   4. Gerencia aprueba una OC nueva: ese total pasa a ser lo aprobado.
--   5. Una OC anulada no bloquea a su proveedor al emitir, ni su número queda en el resumen de la SIC.
--   6. Si la validación o Gerencia rechazan la única OC activa, la SIC vuelve a cotización (igual que cancel_order).
--   7. delete_sic_file bloquea la SIC mientras decide (carrera con record_delivery).

alter table public.sics drop constraint if exists sics_pending_order_step_check;
alter table public.sics add constraint sics_pending_order_step_check
  check (pending_order_step is null or pending_order_step in ('validacion', 'gerencia', 'ambos'));

-- ===== Visibilidad del solicitante mientras valida una OC nueva =====
create or replace function public.can_read_sic_finance(p_sic_id uuid)
 returns boolean language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_sic record;
begin
  if auth.uid() is null then return false; end if;
  if my_role() in ('admin', 'compras', 'gerencia') then return true; end if;
  if has_module('ver-todas-sic') then return true; end if;
  select requester_id, plant_id, status into v_sic from sics where id = p_sic_id;
  if not found then return false; end if;
  if is_jefe_of_plant(v_sic.plant_id) then return true; end if;
  return coalesce(v_sic.requester_id = auth.uid()
     and (v_sic.status = 'pendiente_validacion_tecnica'
          or (v_sic.status = 'orden_emitida'
              and exists (select 1 from sic_orders o where o.sic_id = p_sic_id and o.status = 'por_validar'))), false);
end;
$function$;

create or replace function public.can_read_sic_file(p_sic_id uuid, p_file_type text)
 returns boolean language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role user_role;
  v_sic record;
begin
  if auth.uid() is null then return false; end if;
  v_role := my_role();
  if v_role in ('admin', 'compras', 'gerencia') then return true; end if;
  if has_module('ver-todas-sic') then return true; end if;
  select requester_id, plant_id, status, is_service into v_sic from sics where id = p_sic_id;
  if not found then return false; end if;
  if is_jefe_of_plant(v_sic.plant_id) then return true; end if;
  if v_role = 'panol' then
    return p_file_type in ('remito', 'referencia', 'certificado_calidad')
      and not v_sic.is_service
      and v_sic.status in ('orden_emitida', 'recibida', 'cerrada');
  end if;
  if p_file_type not in ('cotizacion', 'comparacion', 'orden_compra', 'factura', 'otro') then
    return v_sic.requester_id = auth.uid() or is_area_member_of_plant(v_sic.plant_id);
  end if;
  return v_sic.requester_id = auth.uid()
    and p_file_type in ('cotizacion', 'comparacion')
    and (v_sic.status = 'pendiente_validacion_tecnica'
         or (v_sic.status = 'orden_emitida'
             and exists (select 1 from sic_orders o where o.sic_id = p_sic_id and o.status = 'por_validar')));
end;
$function$;

-- ===== sic_orders_sync: 'ambos' y número de OC sin las anuladas =====
create or replace function public.sic_orders_sync(p_sic_id uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_count int;
  v_total numeric;
  v_val boolean;
  v_ger boolean;
begin
  select count(*) into v_count from sic_orders where sic_id = p_sic_id;
  if v_count = 0 then
    update sics set pending_order_step = null where id = p_sic_id and pending_order_step is not null;
    return;
  end if;

  update sic_orders o
  set status = case when exists (select 1 from sic_items i where i.order_id = o.id and i.received_quantity > 0)
                    then 'recibida' else 'anulada' end
  where o.sic_id = p_sic_id and o.status = 'emitida'
    and exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo')
    and not exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo'
                    and i.received_quantity + i.cancelled_quantity < i.quantity);

  update sic_orders o set status = 'anulada'
  where o.sic_id = p_sic_id and o.status = 'pendiente'
    and exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo')
    and not exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo'
                    and i.cancelled_quantity < i.quantity);

  select sum(f.amount) into v_total
  from sic_order_finance f join sic_orders o on o.id = f.order_id
  where f.sic_id = p_sic_id and o.status <> 'anulada';
  if v_total is not null then
    insert into sic_finance (sic_id, final_amount) values (p_sic_id, v_total)
    on conflict (sic_id) do update set final_amount = excluded.final_amount, updated_at = now();
  end if;

  v_val := exists (select 1 from sic_orders o where o.sic_id = p_sic_id and o.status = 'por_validar');
  v_ger := exists (select 1 from sic_orders o where o.sic_id = p_sic_id and o.status = 'por_aprobar');

  update sics s set
    provider_id = (select case when count(distinct o.provider_id) = 1 and count(*) filter (where o.provider_id is null) = 0
                               then min(o.provider_id::text)::uuid end
                   from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
    po_number = (select string_agg(o.po_number, ' · ' order by o.position)
                 from sic_orders o where o.sic_id = p_sic_id and o.po_number is not null and o.status <> 'anulada'),
    is_service = coalesce((select bool_and(o.is_service) from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
                          s.is_service),
    purchase_type = coalesce((select case when count(distinct o.purchase_type) > 1 then 'mixta' else min(o.purchase_type) end
                              from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
                             s.purchase_type),
    pending_order_step = case when v_val and v_ger then 'ambos' when v_ger then 'gerencia' when v_val then 'validacion' end
  where s.id = p_sic_id;
end;
$function$;

-- ===== Si no queda ninguna OC activa, la SIC vuelve a cotización (interna) =====
create or replace function public.sic_back_to_quote_if_empty(p_sic_id uuid)
 returns sic_status language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if exists (select 1 from sic_orders where sic_id = p_sic_id and status <> 'anulada') then
    return (select status from sics where id = p_sic_id);
  end if;
  update sic_finance set final_amount = null, updated_at = now() where sic_id = p_sic_id;
  update sics set status = 'cotizando', pending_order_step = null, updated_at = now() where id = p_sic_id;
  return 'cotizando';
end;
$function$;
revoke all on function public.sic_back_to_quote_if_empty(uuid) from public, anon, authenticated;

-- ===== validate_order =====
create or replace function public.validate_order(p_order_id uuid, p_aprobar boolean, p_note text default null)
 returns sics language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_name text;
  v_note text;
  v_new_status sic_status;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null then raise exception 'Usuario no habilitado'; end if;
  select * into v_order from sic_orders where id = p_order_id;
  if v_order is null then raise exception 'Orden de compra no encontrada'; end if;
  select * into v_sic from sics where id = v_order.sic_id for update;
  select * into v_order from sic_orders where id = p_order_id for update;
  if v_order.status <> 'por_validar' or v_sic.status <> 'orden_emitida' then
    raise exception 'Esta orden de compra no espera validación técnica';
  end if;
  if v_role <> 'admin' and v_sic.requester_id is distinct from v_uid then
    if v_role <> 'area' or not exists (
      select 1 from profiles p where p.id = v_uid and p.active and p.plant_id = v_sic.plant_id
    ) then
      raise exception 'Solo quien emitió la SIC o un jefe de su área puede validarla técnicamente';
    end if;
  end if;
  if not p_aprobar and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá por qué no sirve la cotización';
  end if;

  select name into v_name from providers where id = v_order.provider_id;
  if p_aprobar then
    update sic_orders set status = 'pendiente' where id = p_order_id;
    perform sic_orders_sync(v_sic.id);
    if sic_order_needs_gerencia(v_sic.id) then
      update sic_orders set status = 'por_aprobar' where id = p_order_id;
    end if;
    v_note := 'Validación técnica de la OC ' || coalesce('de ' || v_name, 'nueva') || ': aprobada'
      || case when (select status from sic_orders where id = p_order_id) = 'por_aprobar' then '. Pasa a Gerencia' else '' end;
  else
    perform sic_release_order(p_order_id);
    v_note := 'Validación técnica de la OC ' || coalesce('de ' || v_name, 'nueva') || ': no sirve';
  end if;
  perform sic_orders_sync(v_sic.id);
  v_new_status := sic_back_to_quote_if_empty(v_sic.id);
  if not p_aprobar then
    v_note := v_note || case when v_new_status = 'cotizando' then '. La SIC vuelve a cotización'
                             else '. Los artículos quedan por re-adjudicar' end;
  end if;
  update sics set updated_at = now() where id = v_sic.id;

  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (v_sic.id, v_uid, v_sic.status, v_new_status, v_note, 'orden');

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$function$;

-- ===== approve_order =====
create or replace function public.approve_order(p_order_id uuid, p_aprobar boolean, p_note text default null)
 returns sics language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_name text;
  v_note text;
  v_new_status sic_status;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('gerencia', 'admin') then
    raise exception 'Solo Gerencia puede aprobar esta orden de compra';
  end if;
  select * into v_order from sic_orders where id = p_order_id;
  if v_order is null then raise exception 'Orden de compra no encontrada'; end if;
  select * into v_sic from sics where id = v_order.sic_id for update;
  select * into v_order from sic_orders where id = p_order_id for update;
  if v_order.status <> 'por_aprobar' or v_sic.status <> 'orden_emitida' then
    raise exception 'Esta orden de compra no espera la aprobación de Gerencia';
  end if;
  if not p_aprobar and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá el motivo del rechazo';
  end if;

  select name into v_name from providers where id = v_order.provider_id;
  if p_aprobar then
    update sic_orders set status = 'pendiente' where id = p_order_id;
    perform sic_orders_sync(v_sic.id);
    -- Lo que Gerencia aprobó pasa a ser el nuevo tope para las próximas re-adjudicaciones.
    update sic_finance set approved_amount = greatest(coalesce(approved_amount, 0), coalesce(final_amount, 0)), updated_at = now()
    where sic_id = v_sic.id;
    v_note := 'Gerencia aprobó la OC ' || coalesce('de ' || v_name, 'nueva');
  else
    perform sic_release_order(p_order_id);
    v_note := 'Gerencia rechazó la OC ' || coalesce('de ' || v_name, 'nueva');
  end if;
  perform sic_orders_sync(v_sic.id);
  v_new_status := sic_back_to_quote_if_empty(v_sic.id);
  if not p_aprobar then
    v_note := v_note || case when v_new_status = 'cotizando' then '. La SIC vuelve a cotización'
                             else '. Los artículos quedan por re-adjudicar' end;
  end if;
  update sics set updated_at = now() where id = v_sic.id;

  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (v_sic.id, v_uid, v_sic.status, v_new_status, v_note, 'orden');

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$function$;

-- ===== issue_order: una OC anulada no bloquea a su proveedor =====
create or replace function public.issue_order(p_order_id uuid, p_po_number text default null::text, p_is_service boolean default false,
                                              p_provider_id uuid default null::uuid, p_note text default null::text)
 returns sics language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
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

  if p_provider_id is not null and p_provider_id is distinct from v_order.provider_id then
    if v_order.provider_id is not null then
      raise exception 'El proveedor de esta OC se eligió en la adjudicación';
    end if;
    select * into v_provider from providers where id = p_provider_id;
    if v_provider is null then raise exception 'Proveedor no encontrado'; end if;
    if not v_provider.active then raise exception 'El proveedor está archivado'; end if;
    if exists (select 1 from sic_orders where sic_id = v_sic.id and provider_id = p_provider_id
               and id <> p_order_id and status <> 'anulada') then
      raise exception 'Ese proveedor ya tiene otra OC en esta SIC';
    end if;
    v_order.provider_id := p_provider_id;
  end if;
  if v_order.provider_id is null and v_order.purchase_type <> 'directa' then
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
$function$;

-- ===== delete_sic_file: bloqueo y cotizaciones con la OC emitida solo durante la re-adjudicación =====
create or replace function public.delete_sic_file(p_file_id uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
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
  select * into v_sic from sics where id = v_file.sic_id for update;
  select status into v_order_status from sic_orders where id = v_file.order_id;
  if v_file.file_type in ('cotizacion','comparacion') then
    if v_role not in ('compras','admin')
       or not (v_sic.status in ('enviada', 'cotizando')
               or (v_sic.status = 'orden_emitida' and v_file.order_id is null
                   and exists (select 1 from sic_items i where i.sic_id = v_sic.id and i.review_status = 'activo'
                               and i.order_id is null and i.released_from_order_id is not null))) then
      raise exception 'No se puede eliminar este archivo en el estado actual';
    end if;
  elsif v_file.file_type = 'orden_compra' then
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
