-- Cotización por OC: el archivo de cotización queda ligado a la OC que respalda.
-- 1) award_sic acepta en cada OC un "file_ids" opcional (cotizaciones ya subidas a la SIC) y las vincula a la OC nueva.
--    Como award_sic borra y recrea las OC pendientes (on delete set null), al rehacer se vuelven a vincular.
-- 2) delete_sic_file: Compras también puede quitar cotización y comparación con la SIC enviada
--    (se adjudica desde "Adjudicar ahora" sin pasar por cotizando).


-- p_orders: [{ "purchase_type": "normal"|"cuenta_corriente"|"directa", "provider_id": uuid|null,
--              "amount": numeric|null, "item_ids": [uuid, ...],
--              "file_ids": [uuid, ...] (opcional: cotizaciones de esa OC) }, ...]
create or replace function public.award_sic(p_sic_id uuid, p_orders jsonb, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
  v_order jsonb;
  v_idx int := 0;
  v_type text;
  v_provider providers;
  v_provider_id uuid;
  v_amount numeric;
  v_order_id uuid;
  v_item_id text;
  v_rows int;
  v_items int;
  v_missing int;
  v_has_quote boolean := false;
  v_has_direct boolean := false;
  v_total numeric := 0;
  v_threshold numeric;
  v_new_status sic_status;
  v_summary text := '';
  v_note text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede adjudicar la SIC';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status not in ('enviada', 'cotizando') then
    raise exception 'Solo se puede adjudicar una SIC enviada o en cotización';
  end if;

  if p_orders is null or jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders) = 0 then
    raise exception 'Cargá al menos una orden de compra';
  end if;
  if exists (select 1 from jsonb_array_elements(p_orders) o
             where nullif(o->>'provider_id', '') is not null
             group by o->>'provider_id' having count(*) > 1) then
    raise exception 'Hay un proveedor repetido: juntá sus artículos en una sola OC';
  end if;

  -- Se rehace la adjudicación: las OC pendientes se reemplazan (sus artículos quedan libres).
  delete from sic_orders where sic_id = p_sic_id and status = 'pendiente';
  if exists (select 1 from sic_orders where sic_id = p_sic_id and status <> 'anulada') then
    raise exception 'La SIC ya tiene órdenes de compra emitidas';
  end if;

  for v_order in select * from jsonb_array_elements(p_orders)
  loop
    v_idx := v_idx + 1;
    v_type := coalesce(nullif(v_order->>'purchase_type', ''), 'normal');
    if v_type not in ('normal', 'cuenta_corriente', 'directa') then
      raise exception 'Modalidad inválida en la OC %', v_idx;
    end if;

    v_provider := null;
    v_provider_id := nullif(v_order->>'provider_id', '')::uuid;
    if v_provider_id is not null then
      select * into v_provider from providers where id = v_provider_id;
      if v_provider.id is null then raise exception 'Proveedor no encontrado'; end if;
      if not v_provider.active then raise exception 'El proveedor % está archivado', v_provider.name; end if;
    elsif v_type <> 'directa' then
      raise exception 'Elegí el proveedor de la OC %', v_idx;
    end if;
    if v_type = 'cuenta_corriente' and not v_provider.has_current_account then
      raise exception '% no tiene cuenta corriente habilitada', v_provider.name;
    end if;

    -- Cuenta corriente no lleva monto al adjudicar: se carga con la orden emitida.
    v_amount := case when v_type = 'cuenta_corriente' then null else nullif(v_order->>'amount', '')::numeric end;
    if v_type <> 'cuenta_corriente' and (v_amount is null or v_amount <= 0) then
      raise exception 'Cargá el monto de la OC % (%)', v_idx, coalesce(v_provider.name, 'sin proveedor');
    end if;

    if jsonb_typeof(v_order->'item_ids') is distinct from 'array' or jsonb_array_length(v_order->'item_ids') = 0 then
      raise exception 'La OC % (%) no tiene artículos asignados', v_idx, coalesce(v_provider.name, 'sin proveedor');
    end if;

    insert into sic_orders (sic_id, position, provider_id, purchase_type)
    values (p_sic_id, coalesce((select max(position) from sic_orders where sic_id = p_sic_id), 0) + 1,
            v_provider_id, v_type)
    returning id into v_order_id;
    if v_amount is not null then
      insert into sic_order_finance (order_id, sic_id, amount) values (v_order_id, p_sic_id, v_amount);
      v_total := v_total + v_amount;
    end if;

    v_items := 0;
    for v_item_id in select * from jsonb_array_elements_text(v_order->'item_ids')
    loop
      update sic_items set order_id = v_order_id
      where id = v_item_id::uuid and sic_id = p_sic_id and review_status = 'activo' and order_id is null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'Un artículo está en dos OC o no pertenece a esta SIC';
      end if;
      v_items := v_items + 1;
    end loop;

    -- Cotizaciones de esta OC: tienen que ser archivos de cotización de esta misma SIC.
    if jsonb_typeof(v_order->'file_ids') = 'array' and jsonb_array_length(v_order->'file_ids') > 0 then
      update sic_files set order_id = v_order_id
      where sic_id = p_sic_id and file_type = 'cotizacion' and item_id is null and order_id is null
        and id in (select f::uuid from jsonb_array_elements_text(v_order->'file_ids') f);
      get diagnostics v_rows = row_count;
      if v_rows <> (select count(distinct f) from jsonb_array_elements_text(v_order->'file_ids') f) then
        raise exception 'Una cotización de la OC % no es de esta SIC o está en dos OC', v_idx;
      end if;
    end if;

    v_has_quote := v_has_quote or v_type = 'normal';
    v_has_direct := v_has_direct or v_type = 'directa';
    v_summary := v_summary || case when v_idx > 1 then '; ' else '' end
      || coalesce(v_provider.name, 'sin proveedor') || ' ('
      || case v_type when 'normal' then 'cotización' when 'cuenta_corriente' then 'cuenta corriente' else 'compra directa' end
      || ', ' || v_items || case when v_items = 1 then ' artículo)' else ' artículos)' end;
  end loop;

  select count(*) into v_missing from sic_items
  where sic_id = p_sic_id and review_status = 'activo' and order_id is null;
  if v_missing > 0 then
    raise exception 'Falta asignar % % a una OC', v_missing,
      case when v_missing = 1 then 'artículo' else 'artículos' end;
  end if;

  -- Sin montos (todo cuenta corriente): no queda un total viejo de una adjudicación anterior.
  if v_total = 0 then
    update sic_finance set final_amount = null, updated_at = now() where sic_id = p_sic_id;
  end if;
  perform sic_orders_sync(p_sic_id);

  if v_has_quote then
    v_new_status := 'pendiente_validacion_tecnica';
  elsif v_has_direct then
    select (value #>> '{}')::numeric into v_threshold from app_settings where key = 'gerencia_approval_threshold_ars';
    if v_sic.currency <> 'ARS' or v_total > coalesce(v_threshold, 500000) then
      v_new_status := 'pendiente_aprobacion_gerencia';
    else
      v_new_status := 'aprobada';
    end if;
  else
    v_new_status := 'aprobada';
  end if;

  update sics set status = v_new_status, updated_at = now() where id = p_sic_id;

  v_note := 'Adjudicada: ' || v_summary
    || case when v_new_status = 'pendiente_aprobacion_gerencia' then '. Pasa a Gerencia' else '' end;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, auth.uid(), v_sic.status, v_new_status, v_note);

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$$;
revoke all on function public.award_sic(uuid, jsonb, text) from public, anon;
grant execute on function public.award_sic(uuid, jsonb, text) to authenticated;

create or replace function public.delete_sic_file(p_file_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_file sic_files;
  v_sic sics;
  v_order_status text;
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
    if v_role not in ('compras','admin')
       or not (v_sic.status = 'aprobada'
               or (v_order_status = 'pendiente' and v_sic.status = 'orden_emitida')) then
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
end;
$$;
