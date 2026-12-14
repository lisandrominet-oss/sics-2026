-- Retrocesos, bloque C: la compra se desiste, el proveedor desaparece o el producto llega roto.
--   * cancel_sic: anula también sus OC; se niega si ya se recibió algo (eso se cierra con faltante).
--   * cancel_order: anula una OC emitida sin recepción. Sus artículos quedan libres para re-adjudicar en la
--     misma SIC. Si era la única OC activa, la SIC vuelve a cotización y repite el circuito.
--   * award_released_items / validate_order / approve_order: con otras OC en curso, la OC nueva pasa sus
--     propias firmas (validación técnica y, si supera lo aprobado y el tope, Gerencia) sin frenar a las demás.
--   * register_return: devolución al proveedor antes de cerrar, con reposición o como faltante.
--   * sic_orders_sync: una OC que termina sin nada recibido queda anulada (no "recibida"); y marca en la SIC
--     qué firma espera una OC nueva (pending_order_step) para las bandejas.

-- ===== Esquema =====
alter table public.sic_items add column if not exists released_from_order_id uuid
  references public.sic_orders(id) on delete set null;
alter table public.sic_items add column if not exists returned_quantity numeric not null default 0;
alter table public.sic_items drop constraint if exists sic_items_returned_quantity_check;
alter table public.sic_items add constraint sic_items_returned_quantity_check check (returned_quantity >= 0);

alter table public.sic_orders drop constraint if exists sic_orders_status_check;
alter table public.sic_orders add constraint sic_orders_status_check
  check (status in ('pendiente', 'emitida', 'recibida', 'anulada', 'por_validar', 'por_aprobar'));

-- Un proveedor puede volver a tener OC en la SIC si la anterior quedó anulada (rechazo de Gerencia, OC anulada).
drop index if exists public.sic_orders_sic_provider_uidx;
create unique index sic_orders_sic_provider_uidx on public.sic_orders (sic_id, provider_id)
  where provider_id is not null and status <> 'anulada';

alter table public.sics add column if not exists pending_order_step text;
alter table public.sics drop constraint if exists sics_pending_order_step_check;
alter table public.sics add constraint sics_pending_order_step_check
  check (pending_order_step is null or pending_order_step in ('validacion', 'gerencia'));

-- ===== Auxiliares (internas) =====

-- Libera los artículos pendientes de una OC y la anula. Devuelve cuántos artículos quedaron libres.
create or replace function public.sic_release_order(p_order_id uuid)
 returns int
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_rows int;
begin
  update sic_items
  set released_from_order_id = p_order_id, order_id = null
  where order_id = p_order_id and review_status = 'activo'
    and received_quantity + cancelled_quantity < quantity;
  get diagnostics v_rows = row_count;
  update sic_orders set status = 'anulada' where id = p_order_id;
  return v_rows;
end;
$function$;

-- ¿La SIC necesita a Gerencia para la OC nueva? Solo si el total vigente supera lo ya aprobado
-- y además la regla normal lo pediría (USD, o ARS por encima del tope).
create or replace function public.sic_order_needs_gerencia(p_sic_id uuid)
 returns boolean
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_currency currency_code;
  v_total numeric;
  v_approved numeric;
  v_threshold numeric;
begin
  select currency into v_currency from sics where id = p_sic_id;
  select coalesce(sum(f.amount), 0) into v_total
  from sic_order_finance f join sic_orders o on o.id = f.order_id
  where f.sic_id = p_sic_id and o.status <> 'anulada';
  select coalesce(approved_amount, final_amount, 0) into v_approved from sic_finance where sic_id = p_sic_id;
  select (value #>> '{}')::numeric into v_threshold from app_settings where key = 'gerencia_approval_threshold_ars';
  return v_total > coalesce(v_approved, 0)
     and (v_currency <> 'ARS' or v_total > coalesce(v_threshold, 500000));
end;
$function$;

revoke all on function public.sic_release_order(uuid) from public, anon, authenticated;
revoke all on function public.sic_order_needs_gerencia(uuid) from public, anon, authenticated;

-- ===== sic_orders_sync =====
create or replace function public.sic_orders_sync(p_sic_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_count int;
  v_total numeric;
begin
  select count(*) into v_count from sic_orders where sic_id = p_sic_id;
  if v_count = 0 then
    update sics set pending_order_step = null where id = p_sic_id and pending_order_step is not null;
    return;
  end if;

  -- Emitida y sin nada pendiente: recibida si llegó algo; anulada si todo fue faltante o devolución sin reposición.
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

  update sics s set
    provider_id = (select case when count(distinct o.provider_id) = 1 and count(*) filter (where o.provider_id is null) = 0
                               then min(o.provider_id::text)::uuid end
                   from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
    po_number = (select string_agg(o.po_number, ' · ' order by o.position)
                 from sic_orders o where o.sic_id = p_sic_id and o.po_number is not null),
    is_service = coalesce((select bool_and(o.is_service) from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
                          s.is_service),
    purchase_type = coalesce((select case when count(distinct o.purchase_type) > 1 then 'mixta' else min(o.purchase_type) end
                              from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
                             s.purchase_type),
    pending_order_step = case
      when exists (select 1 from sic_orders o where o.sic_id = p_sic_id and o.status = 'por_aprobar') then 'gerencia'
      when exists (select 1 from sic_orders o where o.sic_id = p_sic_id and o.status = 'por_validar') then 'validacion'
    end
  where s.id = p_sic_id;
end;
$function$;

-- ===== Montos visibles para el solicitante mientras valida una OC nueva =====
create or replace function public.can_read_sic_finance(p_sic_id uuid)
 returns boolean
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sic record;
begin
  if auth.uid() is null then return false; end if;
  if my_role() in ('admin', 'compras', 'gerencia') then return true; end if;
  if has_module('ver-todas-sic') then return true; end if;
  select requester_id, plant_id, status, pending_order_step into v_sic from sics where id = p_sic_id;
  if not found then return false; end if;
  if is_jefe_of_plant(v_sic.plant_id) then return true; end if;
  return v_sic.requester_id = auth.uid()
     and (v_sic.status = 'pendiente_validacion_tecnica'
          or (v_sic.status = 'orden_emitida' and v_sic.pending_order_step = 'validacion'));
end;
$function$;

-- ===== cancel_sic =====
create or replace function public.cancel_sic(p_sic_id uuid, p_note text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_sic sics;
  v_orders int;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null then raise exception 'Usuario no habilitado'; end if;
  if p_note is null or btrim(p_note) = '' then
    raise exception 'Tenés que indicar el motivo de la anulación';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status in ('cerrada', 'anulada') then
    raise exception 'Esta SIC ya está % y no se puede anular', v_sic.status;
  end if;

  if v_role not in ('compras', 'admin') then
    if v_sic.requester_id is distinct from v_uid then
      raise exception 'Solo quien emitió la SIC puede anularla';
    end if;
    if v_sic.status not in ('pendiente_aprobacion_jefe', 'en_observacion', 'enviada') then
      raise exception 'Compras ya tomó esta SIC. Pedile a Compras que la anule.';
    end if;
  end if;

  -- Lo recibido no se anula: lo que no va a llegar se da de baja como faltante y la SIC se cierra.
  if exists (select 1 from sic_items where sic_id = p_sic_id and received_quantity > 0) then
    raise exception 'Ya se recibió mercadería: cargá el faltante de lo que no va a llegar y cerrá la SIC';
  end if;

  update sic_orders set status = 'anulada'
  where sic_id = p_sic_id and status in ('pendiente', 'emitida', 'por_validar', 'por_aprobar');
  get diagnostics v_orders = row_count;

  update sics set status = 'anulada', pending_order_step = null, updated_at = now() where id = p_sic_id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, v_uid, v_sic.status, 'anulada',
          btrim(p_note) || case when v_orders > 0
                                then '. Se anuló también ' || case when v_orders = 1 then 'la orden de compra' else 'las ' || v_orders || ' órdenes de compra' end
                                else '' end);

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

-- ===== cancel_order =====
create or replace function public.cancel_order(p_order_id uuid, p_note text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_name text;
  v_released int;
  v_new_status sic_status;
  v_note text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede anular una orden de compra';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá por qué se anula la orden de compra';
  end if;

  select * into v_order from sic_orders where id = p_order_id;
  if v_order is null then raise exception 'Orden de compra no encontrada'; end if;
  select * into v_sic from sics where id = v_order.sic_id for update;
  select * into v_order from sic_orders where id = p_order_id for update;

  if v_sic.status <> 'orden_emitida' then
    raise exception 'Una orden de compra se anula con la SIC en "orden emitida"';
  end if;
  if v_order.status not in ('emitida', 'pendiente') then
    raise exception 'Esta orden de compra no se puede anular en su estado actual';
  end if;
  if exists (select 1 from sic_items where order_id = p_order_id and received_quantity > 0) then
    raise exception 'Ya se recibió parte de esta OC: cargá el faltante de lo que no va a llegar';
  end if;

  -- Lo aprobado se conserva: la OC nueva se compara contra esto.
  insert into sic_finance (sic_id, final_amount) values (v_sic.id, null) on conflict (sic_id) do nothing;
  update sic_finance set approved_amount = coalesce(approved_amount, final_amount), updated_at = now() where sic_id = v_sic.id;
  update sic_order_finance set approved_amount = coalesce(approved_amount, amount), updated_at = now() where order_id = p_order_id;

  v_released := sic_release_order(p_order_id);
  select name into v_name from providers where id = v_order.provider_id;

  if not exists (select 1 from sic_orders where sic_id = v_sic.id and status <> 'anulada') then
    -- Era la única OC activa: la SIC vuelve a cotización y repite el circuito completo.
    v_new_status := 'cotizando';
    update sic_finance set final_amount = null, updated_at = now() where sic_id = v_sic.id;
  else
    v_new_status := v_sic.status;
  end if;

  perform sic_orders_sync(v_sic.id);
  update sics set status = v_new_status, updated_at = now() where id = v_sic.id;

  v_note := 'OC ' || coalesce(v_order.po_number || ' ', '') || coalesce('de ' || v_name || ' ', '') || 'anulada. '
    || btrim(p_note) || '. '
    || v_released || case when v_released = 1 then ' artículo' else ' artículos' end
    || case when v_new_status = 'cotizando' then ' vuelven a cotización' else ' quedan por re-adjudicar' end;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (v_sic.id, v_uid, v_sic.status, v_new_status, v_note, 'anulacion_oc');

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$function$;

-- ===== award_released_items =====
-- p_orders: [{ "purchase_type": "normal"|"cuenta_corriente"|"directa", "provider_id": uuid|null,
--              "amount": numeric|null, "item_ids": [uuid, ...], "file_ids": [uuid, ...] (opcional) }, ...]
create or replace function public.award_released_items(p_sic_id uuid, p_orders jsonb, p_note text default null)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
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
  v_created uuid[] := '{}';
  v_needs_gerencia boolean;
  v_summary text := '';
  v_step text;
  v_note text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede re-adjudicar';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'orden_emitida' then
    raise exception 'Solo se re-adjudica con la SIC en "orden emitida"';
  end if;
  if not exists (select 1 from sic_items where sic_id = p_sic_id and review_status = 'activo'
                 and order_id is null and released_from_order_id is not null) then
    raise exception 'No hay artículos por re-adjudicar';
  end if;
  if p_orders is null or jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders) = 0 then
    raise exception 'Cargá al menos una orden de compra';
  end if;
  if exists (select 1 from jsonb_array_elements(p_orders) o
             where nullif(o->>'provider_id', '') is not null
             group by o->>'provider_id' having count(*) > 1) then
    raise exception 'Hay un proveedor repetido: juntá sus artículos en una sola OC';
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
      if exists (select 1 from sic_orders where sic_id = p_sic_id and provider_id = v_provider_id and status <> 'anulada') then
        raise exception '% ya tiene una OC en esta SIC', v_provider.name;
      end if;
    elsif v_type <> 'directa' then
      raise exception 'Elegí el proveedor de la OC %', v_idx;
    end if;
    if v_type = 'cuenta_corriente' and not v_provider.has_current_account then
      raise exception '% no tiene cuenta corriente habilitada', v_provider.name;
    end if;

    v_amount := case when v_type = 'cuenta_corriente' then null else nullif(v_order->>'amount', '')::numeric end;
    if v_type <> 'cuenta_corriente' and (v_amount is null or v_amount <= 0) then
      raise exception 'Cargá el monto de la OC % (%)', v_idx, coalesce(v_provider.name, 'sin proveedor');
    end if;
    if jsonb_typeof(v_order->'item_ids') is distinct from 'array' or jsonb_array_length(v_order->'item_ids') = 0 then
      raise exception 'La OC % (%) no tiene artículos asignados', v_idx, coalesce(v_provider.name, 'sin proveedor');
    end if;

    -- Una cotización espera la validación técnica; el resto se decide después de crear todas.
    insert into sic_orders (sic_id, position, provider_id, purchase_type, status)
    values (p_sic_id, coalesce((select max(position) from sic_orders where sic_id = p_sic_id), 0) + 1,
            v_provider_id, v_type, case when v_type = 'normal' then 'por_validar' else 'pendiente' end)
    returning id into v_order_id;
    v_created := v_created || v_order_id;
    if v_amount is not null then
      insert into sic_order_finance (order_id, sic_id, amount) values (v_order_id, p_sic_id, v_amount);
    end if;

    v_items := 0;
    for v_item_id in select * from jsonb_array_elements_text(v_order->'item_ids')
    loop
      update sic_items set order_id = v_order_id
      where id = v_item_id::uuid and sic_id = p_sic_id and review_status = 'activo'
        and order_id is null and released_from_order_id is not null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'Un artículo está en dos OC o no está por re-adjudicar';
      end if;
      v_items := v_items + 1;
    end loop;

    if jsonb_typeof(v_order->'file_ids') = 'array' and jsonb_array_length(v_order->'file_ids') > 0 then
      update sic_files set order_id = v_order_id
      where sic_id = p_sic_id and file_type = 'cotizacion' and item_id is null and order_id is null
        and id in (select f::uuid from jsonb_array_elements_text(v_order->'file_ids') f);
      get diagnostics v_rows = row_count;
      if v_rows <> (select count(distinct f) from jsonb_array_elements_text(v_order->'file_ids') f) then
        raise exception 'Una cotización de la OC % no es de esta SIC o está en dos OC', v_idx;
      end if;
    end if;

    v_summary := v_summary || case when v_idx > 1 then '; ' else '' end
      || coalesce(v_provider.name, 'sin proveedor') || ' ('
      || case v_type when 'normal' then 'cotización' when 'cuenta_corriente' then 'cuenta corriente' else 'compra directa' end
      || ', ' || v_items || case when v_items = 1 then ' artículo)' else ' artículos)' end;
  end loop;

  select count(*) into v_missing from sic_items
  where sic_id = p_sic_id and review_status = 'activo' and order_id is null and released_from_order_id is not null;
  if v_missing > 0 then
    raise exception 'Falta asignar % % a una OC (o cargalos como faltante si no se van a comprar)', v_missing,
      case when v_missing = 1 then 'artículo' else 'artículos' end;
  end if;

  -- Las OC sin cotización (directa, cuenta corriente) van a Gerencia si el nuevo total lo pide.
  perform sic_orders_sync(p_sic_id);
  v_needs_gerencia := sic_order_needs_gerencia(p_sic_id);
  if v_needs_gerencia then
    update sic_orders set status = 'por_aprobar' where id = any(v_created) and status = 'pendiente';
    perform sic_orders_sync(p_sic_id);
  end if;

  select pending_order_step into v_step from sics where id = p_sic_id;
  update sics set updated_at = now() where id = p_sic_id;
  v_note := 'Re-adjudicación: ' || v_summary
    || case v_step when 'validacion' then '. Espera la validación técnica'
                   when 'gerencia' then '. Pasa a Gerencia'
                   else '. Lista para emitir' end;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (p_sic_id, v_uid, v_sic.status, v_sic.status, v_note, 'orden');

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

-- ===== validate_order =====
create or replace function public.validate_order(p_order_id uuid, p_aprobar boolean, p_note text default null)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_name text;
  v_note text;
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
    v_note := 'Validación técnica de la OC ' || coalesce('de ' || v_name, 'nueva') || ': no sirve. Los artículos quedan por re-adjudicar';
  end if;
  perform sic_orders_sync(v_sic.id);
  update sics set updated_at = now() where id = v_sic.id;

  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (v_sic.id, v_uid, v_sic.status, v_sic.status, v_note, 'orden');

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$function$;

-- ===== approve_order =====
create or replace function public.approve_order(p_order_id uuid, p_aprobar boolean, p_note text default null)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_name text;
  v_note text;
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
    v_note := 'Gerencia aprobó la OC ' || coalesce('de ' || v_name, 'nueva');
  else
    perform sic_release_order(p_order_id);
    v_note := 'Gerencia rechazó la OC ' || coalesce('de ' || v_name, 'nueva') || '. Los artículos quedan por re-adjudicar';
  end if;
  perform sic_orders_sync(v_sic.id);
  update sics set updated_at = now() where id = v_sic.id;

  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (v_sic.id, v_uid, v_sic.status, v_sic.status, v_note, 'orden');

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$function$;

-- ===== register_return =====
-- p_items: [{ "item_id": uuid, "quantity": numeric }, ...]
-- p_order_amounts (sin reposición): [{ "order_id": uuid, "amount": numeric }, ...] para las OC con monto.
create or replace function public.register_return(p_sic_id uuid, p_items jsonb, p_replace boolean,
                                                  p_order_amounts jsonb default null, p_note text default null)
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
  v_qty numeric;
  v_count int := 0;
  v_text text := '';
  v_affected uuid[] := '{}';
  v_order_id uuid;
  v_amount numeric;
  v_fin sic_order_finance;
  v_name text;
  v_all_complete boolean;
  v_any_received boolean;
  v_new_status sic_status;
  v_note text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede registrar una devolución al proveedor';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá el motivo de la devolución';
  end if;
  if p_replace is null then raise exception 'Indicá si el proveedor repone lo devuelto'; end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status not in ('orden_emitida', 'recibida') then
    raise exception 'La devolución se registra con la OC emitida o recibida, antes de cerrar la SIC';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Indicá al menos un artículo devuelto';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := nullif(v_item->>'quantity', '')::numeric;
    if v_qty is null or v_qty = 0 then continue; end if;
    if v_qty < 0 then raise exception 'La cantidad devuelta no puede ser negativa'; end if;
    select * into v_row from sic_items
    where id = (v_item->>'item_id')::uuid and sic_id = p_sic_id and review_status = 'activo'
    for update;
    if v_row is null then raise exception 'Artículo no encontrado en esta SIC'; end if;
    if exists (select 1 from sic_orders o where o.id = v_row.order_id and o.is_service) then
      raise exception '"%" es de una OC de servicio: los servicios no se devuelven por cantidades', v_row.description;
    end if;
    if v_qty > v_row.received_quantity then
      raise exception 'En "%" no se pueden devolver % unidades: se recibieron %', v_row.description, v_qty, v_row.received_quantity;
    end if;

    update sic_items
    set received_quantity = received_quantity - v_qty,
        returned_quantity = returned_quantity + v_qty,
        cancelled_quantity = cancelled_quantity + case when p_replace then 0 else v_qty end
    where id = v_row.id;
    if v_row.order_id is not null and not v_row.order_id = any(v_affected) then
      v_affected := v_affected || v_row.order_id;
    end if;
    v_count := v_count + 1;
    v_text := v_text || case when v_count > 1 then '; ' else '' end || v_row.description || ': ' || v_qty::text;
  end loop;
  if v_count = 0 then raise exception 'Indicá al menos un artículo devuelto'; end if;

  -- Sin reposición, lo devuelto deja de comprarse: el monto de cada OC con monto baja (o queda igual).
  if not p_replace then
    update sic_finance set approved_amount = coalesce(approved_amount, final_amount), updated_at = now() where sic_id = p_sic_id;
    for v_item in select * from jsonb_array_elements(coalesce(p_order_amounts, '[]'::jsonb))
    loop
      v_order_id := (v_item->>'order_id')::uuid;
      v_amount := nullif(v_item->>'amount', '')::numeric;
      select f.* into v_fin from sic_order_finance f join sic_orders o on o.id = f.order_id
      where f.order_id = v_order_id and o.sic_id = p_sic_id for update of f;
      if v_fin.order_id is null then raise exception 'Orden de compra no encontrada en esta SIC'; end if;
      select p.name into v_name from sic_orders o left join providers p on p.id = o.provider_id where o.id = v_order_id;
      if v_amount is null or v_amount < 0 then raise exception 'Cargá el nuevo monto de %', coalesce(v_name, 'la OC'); end if;
      if v_fin.amount is not null and v_amount > v_fin.amount then
        raise exception 'El nuevo monto de % no puede superar el vigente', coalesce(v_name, 'la OC');
      end if;
      update sic_order_finance set approved_amount = coalesce(approved_amount, amount), amount = v_amount, updated_at = now()
      where order_id = v_order_id;
    end loop;

    select p.name into v_name
    from unnest(v_affected) a(order_id)
    join sic_orders o on o.id = a.order_id
    join sic_order_finance f on f.order_id = a.order_id and f.amount is not null
    left join providers p on p.id = o.provider_id
    where not exists (select 1 from jsonb_array_elements(coalesce(p_order_amounts, '[]'::jsonb)) x
                      where (x->>'order_id')::uuid = a.order_id)
    limit 1;
    if found then
      raise exception 'Falta el nuevo monto de %', coalesce(v_name, 'una OC');
    end if;
  end if;

  -- Las OC que vuelven a esperar mercadería se reabren.
  update sic_orders o set status = 'emitida'
  where o.sic_id = p_sic_id and o.status = 'recibida'
    and exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo'
                and i.received_quantity + i.cancelled_quantity < i.quantity);
  perform sic_orders_sync(p_sic_id);

  select bool_and(received_quantity + cancelled_quantity >= quantity), bool_or(received_quantity > 0)
  into v_all_complete, v_any_received
  from sic_items where sic_id = p_sic_id and review_status = 'activo';

  if v_all_complete and not coalesce(v_any_received, false) then
    -- Se devolvió todo y no hay reposición: no queda compra.
    v_new_status := 'anulada';
    update sic_orders set status = 'anulada' where sic_id = p_sic_id and status <> 'anulada';
  elsif v_all_complete then
    v_new_status := 'recibida';
  else
    v_new_status := 'orden_emitida';
  end if;

  update sics set status = v_new_status, pending_order_step = case when v_new_status = 'anulada' then null else pending_order_step end,
                  updated_at = now()
  where id = p_sic_id;

  v_note := 'Devolución al proveedor — ' || v_text
    || case when p_replace then '. Espera reposición' else '. Sin reposición: pasa a faltante' end
    || case when v_new_status = 'anulada' then '. No queda nada recibido: la SIC se anula' else '' end
    || '. ' || btrim(p_note);
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (p_sic_id, v_uid, v_sic.status, v_new_status, v_note, 'devolucion');

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

-- ===== record_delivery: no recibe artículos liberados de una OC anulada =====
create or replace function public.record_delivery(p_sic_id uuid, p_deliveries jsonb, p_note text default null::text, p_order_id uuid default null::uuid)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role user_role;
  v_sic sics;
  v_order sic_orders;
  v_provider_name text;
  v_service boolean;
  v_item jsonb;
  v_qty numeric;
  v_rows int;
  v_all_complete boolean;
  v_multi boolean;
  v_default_note text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('panol','compras','admin') then
    raise exception 'Solo Pañol o Compras pueden registrar la recepción';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'orden_emitida' then
    raise exception 'La SIC no está en estado "orden emitida"';
  end if;
  v_multi := sic_orders_count(p_sic_id) > 1;

  if p_order_id is not null then
    select * into v_order from sic_orders where id = p_order_id and sic_id = p_sic_id for update;
    if v_order is null then raise exception 'La orden de compra no pertenece a esta SIC'; end if;
    if v_order.status in ('pendiente', 'por_validar', 'por_aprobar') then raise exception 'Esta orden de compra todavía no se emitió'; end if;
    if v_order.status = 'anulada' then raise exception 'Esta orden de compra está anulada'; end if;
    if v_order.status <> 'emitida' then raise exception 'Esta orden de compra ya se recibió completa'; end if;
    v_service := v_order.is_service;
    select name into v_provider_name from providers where id = v_order.provider_id;
    if not exists (select 1 from sic_files where sic_id = p_sic_id and file_type = 'remito'
                   and (order_id = p_order_id or (order_id is null and not v_multi))) then
      raise exception 'Debe subir al menos un remito de esta OC antes de registrar la recepción';
    end if;
  else
    v_service := v_sic.is_service;
    if not exists (select 1 from sic_files where sic_id = p_sic_id and file_type = 'remito') then
      raise exception 'Debe subir al menos un remito antes de registrar la recepción';
    end if;
  end if;

  if v_role = 'panol' and v_service then
    raise exception 'Los servicios los recibe Compras';
  end if;

  if v_service then
    update sic_items i set received_quantity = i.quantity - i.cancelled_quantity
    where i.sic_id = p_sic_id and i.review_status = 'activo'
      and (p_order_id is null or i.order_id = p_order_id)
      and ((i.order_id is null and i.released_from_order_id is null)
           or exists (select 1 from sic_orders o where o.id = i.order_id and o.status = 'emitida'));
    v_default_note := 'Servicio recibido';
  else
    for v_item in select * from jsonb_array_elements(coalesce(p_deliveries, '[]'::jsonb))
    loop
      v_qty := coalesce(nullif(v_item->>'quantity_received', '')::numeric, 0);
      if v_qty < 0 then raise exception 'La cantidad recibida no puede ser negativa'; end if;
      if v_qty = 0 then continue; end if;
      update sic_items i
      set received_quantity = least(i.quantity - i.cancelled_quantity, i.received_quantity + v_qty)
      where i.id = (v_item->>'item_id')::uuid and i.sic_id = p_sic_id and i.review_status = 'activo'
        and (p_order_id is null or i.order_id = p_order_id)
        and ((i.order_id is null and i.released_from_order_id is null)
             or exists (select 1 from sic_orders o where o.id = i.order_id and o.status = 'emitida'))
        and (v_role <> 'panol' or not exists (select 1 from sic_orders o where o.id = i.order_id and o.is_service));
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'Hay un artículo que no pertenece a una orden de compra emitida';
      end if;
    end loop;
  end if;

  perform sic_orders_sync(p_sic_id);

  select bool_and(received_quantity + cancelled_quantity >= quantity) into v_all_complete
  from sic_items where sic_id = p_sic_id and review_status = 'activo';

  if p_order_id is not null and v_multi then
    v_default_note := 'Recepción de ' || coalesce(v_provider_name, 'la OC')
      || case when (select status from sic_orders where id = p_order_id) = 'recibida' then ' completa' else ' parcial' end;
  end if;

  if v_all_complete then
    update sics set status = 'recibida', updated_at = now() where id = p_sic_id;
    insert into sic_events (sic_id, actor_id, from_status, to_status, note)
    values (p_sic_id, auth.uid(), 'orden_emitida', 'recibida', coalesce(p_note, v_default_note, 'Recepción completa'));
  else
    update sics set updated_at = now() where id = p_sic_id;
    insert into sic_events (sic_id, actor_id, from_status, to_status, note)
    values (p_sic_id, auth.uid(), 'orden_emitida', 'orden_emitida', coalesce(p_note, v_default_note, 'Recepción parcial registrada'));
  end if;

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end; $function$;

-- ===== delete_sic_file: borradores de cotización también durante la re-adjudicación =====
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
    if v_role not in ('compras','admin')
       or not (v_sic.status in ('enviada', 'cotizando')
               or (v_sic.status = 'orden_emitida' and v_file.order_id is null)) then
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
    if v_role not in ('panol','compras','admin') or v_sic.status <> 'orden_emitida' or (v_role = 'panol' and v_sic.is_service) then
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
    v_label := case v_file.file_type when 'orden_compra' then 'Orden de compra' when 'remito' then 'Remito' when 'factura' then 'Factura'
      when 'certificado_calidad' then 'Certificado de calidad' else 'Archivo' end;
    insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
    values (v_sic.id, auth.uid(), v_sic.status, v_sic.status,
            'Archivo eliminado: ' || v_label || ' · ' || coalesce(v_file.file_name, 'sin nombre'), 'archivo');
  end if;
end;
$function$;

revoke all on function public.cancel_order(uuid, text) from public, anon;
revoke all on function public.award_released_items(uuid, jsonb, text) from public, anon;
revoke all on function public.validate_order(uuid, boolean, text) from public, anon;
revoke all on function public.approve_order(uuid, boolean, text) from public, anon;
revoke all on function public.register_return(uuid, jsonb, boolean, jsonb, text) from public, anon;
grant execute on function public.cancel_order(uuid, text) to authenticated;
grant execute on function public.award_released_items(uuid, jsonb, text) to authenticated;
grant execute on function public.validate_order(uuid, boolean, text) to authenticated;
grant execute on function public.approve_order(uuid, boolean, text) to authenticated;
grant execute on function public.register_return(uuid, jsonb, boolean, jsonb, text) to authenticated;
