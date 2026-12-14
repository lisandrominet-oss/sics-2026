-- Ajustes de la revisión de las OC por proveedor (2026-12-11):
-- 1. Faltante que cubre toda una OC: se acepta monto 0 para esa OC y las OC anuladas no suman al total.
-- 2. SIC mixta (servicio y bienes): Pañol no recibe artículos de una OC de servicio (tampoco por la firma vieja),
--    no ve las OC de servicio ni su proveedor, y no se registra faltante sobre una OC de servicio.

create or replace function public.sic_orders_sync(p_sic_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_count int;
  v_total numeric;
begin
  select count(*) into v_count from sic_orders where sic_id = p_sic_id;
  if v_count = 0 then return; end if;

  -- Emitida → recibida cuando todos sus artículos están completos (recibido + faltante).
  update sic_orders o set status = 'recibida'
  where o.sic_id = p_sic_id and o.status = 'emitida'
    and not exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo'
                    and i.received_quantity + i.cancelled_quantity < i.quantity);

  -- Pendiente → anulada cuando el faltante cubrió todo antes de emitirla.
  update sic_orders o set status = 'anulada'
  where o.sic_id = p_sic_id and o.status = 'pendiente'
    and exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo')
    and not exists (select 1 from sic_items i where i.order_id = o.id and i.review_status = 'activo'
                    and i.cancelled_quantity < i.quantity);

  -- Total de la SIC = suma de las OC (solo si hay montos por OC).
  -- Las OC anuladas (el faltante cubrió todo antes de emitirlas) no suman.
  select sum(f.amount) into v_total
  from sic_order_finance f join sic_orders o on o.id = f.order_id
  where f.sic_id = p_sic_id and o.status <> 'anulada';
  if v_total is not null then
    insert into sic_finance (sic_id, final_amount) values (p_sic_id, v_total)
    on conflict (sic_id) do update set final_amount = excluded.final_amount, updated_at = now();
  end if;

  -- Resumen en sics: proveedor si hay uno solo, números de OC y si todo es servicio.
  update sics s set
    provider_id = (select case when count(distinct o.provider_id) = 1 and count(*) filter (where o.provider_id is null) = 0
                               then min(o.provider_id::text)::uuid end
                   from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
    po_number = (select string_agg(o.po_number, ' · ' order by o.position)
                 from sic_orders o where o.sic_id = p_sic_id and o.po_number is not null),
    is_service = coalesce((select bool_and(o.is_service) from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada'),
                          s.is_service)
  where s.id = p_sic_id;
end;
$$;

create or replace function public.register_shortfall(
  p_sic_id uuid,
  p_items jsonb,
  p_new_amount numeric default null,
  p_create_child boolean default false,
  p_note text default null,
  p_order_amounts jsonb default null
)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_sic sics;
  v_child sics;
  v_final numeric;
  v_item jsonb;
  v_row sic_items;
  v_missing numeric;
  v_pending numeric;
  v_count int := 0;
  v_text text := '';
  v_all_done boolean;
  v_any_received boolean;
  v_new_status sic_status;
  v_year int := extract(year from now())::int;
  v_seq int;
  v_prefix text;
  v_code text;
  v_pos int := 0;
  v_note text;
  v_affected uuid[] := '{}';
  v_order_fin sic_order_finance;
  v_order_id uuid;
  v_amount numeric;
  v_name text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede registrar un faltante del proveedor';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status not in ('aprobada','orden_emitida') then
    raise exception 'El faltante se registra con la SIC aprobada o con la orden de compra emitida';
  end if;
  if v_sic.is_service then
    raise exception 'Los servicios no se cuentan por cantidades: si cambió el alcance, anulá la SIC y emití una nueva';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Indicá al menos un artículo con faltante';
  end if;

  -- Artículos: cada faltante tiene que caber en lo pendiente (pedido - recibido - faltante anterior).
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_missing := nullif(v_item->>'missing_quantity', '')::numeric;
    if v_missing is null or v_missing = 0 then continue; end if;
    if v_missing < 0 then raise exception 'La cantidad que no se entrega no puede ser negativa'; end if;

    select * into v_row from sic_items
    where id = (v_item->>'item_id')::uuid and sic_id = p_sic_id and review_status = 'activo'
    for update;
    if v_row is null then raise exception 'Artículo no encontrado en esta SIC'; end if;
    if exists (select 1 from sic_orders o where o.id = v_row.order_id and o.is_service) then
      raise exception '"%" es de una OC de servicio: los servicios no se cuentan por cantidades', v_row.description;
    end if;

    v_pending := v_row.quantity - v_row.received_quantity - v_row.cancelled_quantity;
    if v_missing > v_pending then
      raise exception 'En "%" no pueden faltar % unidades: quedan % pendientes', v_row.description, v_missing, v_pending;
    end if;

    update sic_items set cancelled_quantity = cancelled_quantity + v_missing where id = v_row.id;
    if v_row.order_id is not null and not v_row.order_id = any(v_affected) then
      v_affected := v_affected || v_row.order_id;
    end if;
    v_count := v_count + 1;
    v_text := v_text || case when v_count > 1 then '; ' else '' end
      || v_row.description || ': ' || v_missing::text || ' de ' || v_row.quantity::text || ' no se entregan';
  end loop;

  if v_count = 0 then raise exception 'Indicá al menos un artículo con faltante'; end if;

  select bool_and(received_quantity + cancelled_quantity >= quantity), bool_or(received_quantity > 0)
  into v_all_done, v_any_received
  from sic_items where sic_id = p_sic_id and review_status = 'activo';

  if v_all_done and not coalesce(v_any_received, false) then
    raise exception 'Si no se entrega nada de lo pedido, anulá la SIC';
  end if;

  -- Monto: igual o menor al vigente; el aprobado original se conserva (en la SIC y en cada OC).
  select final_amount into v_final from sic_finance where sic_id = p_sic_id;
  if v_final is not null then
    if not exists (select 1 from sic_order_finance where sic_id = p_sic_id and amount is not null) then
      -- SIC sin montos por OC: como antes, sobre el total.
      if p_new_amount is null or p_new_amount <= 0 then
        raise exception 'Cargá el nuevo monto final de la compra';
      end if;
      if p_new_amount > v_final then
        raise exception 'El nuevo monto no puede superar el monto aprobado';
      end if;
      update sic_finance
      set approved_amount = coalesce(approved_amount, final_amount), final_amount = p_new_amount, updated_at = now()
      where sic_id = p_sic_id;
    else
      update sic_finance set approved_amount = coalesce(approved_amount, final_amount), updated_at = now()
      where sic_id = p_sic_id;

      if p_order_amounts is null then
        -- Firma vieja: solo vale con una OC.
        if sic_orders_count(p_sic_id) <> 1 then
          raise exception 'Cargá el nuevo monto de cada orden de compra con faltante';
        end if;
        if p_new_amount is null or p_new_amount <= 0 then
          raise exception 'Cargá el nuevo monto final de la compra';
        end if;
        select o.id into v_order_id from sic_orders o where o.sic_id = p_sic_id and o.status <> 'anulada' limit 1;
        p_order_amounts := jsonb_build_array(jsonb_build_object('order_id', v_order_id, 'amount', p_new_amount));
      end if;

      for v_item in select * from jsonb_array_elements(p_order_amounts)
      loop
        v_order_id := (v_item->>'order_id')::uuid;
        v_amount := nullif(v_item->>'amount', '')::numeric;
        select f.* into v_order_fin from sic_order_finance f
          join sic_orders o on o.id = f.order_id
          where f.order_id = v_order_id and o.sic_id = p_sic_id for update of f;
        if v_order_fin.order_id is null then raise exception 'Orden de compra no encontrada en esta SIC'; end if;
        select p.name into v_name from sic_orders o left join providers p on p.id = o.provider_id where o.id = v_order_id;
        -- Monto 0 solo si de esa OC ya no llega nada (todo es faltante y no se recibió nada).
        if v_amount is null or v_amount < 0
           or (v_amount = 0 and exists (select 1 from sic_items i where i.order_id = v_order_id and i.review_status = 'activo'
                                        and (i.received_quantity > 0 or i.cancelled_quantity < i.quantity))) then
          raise exception 'Cargá el nuevo monto de %', coalesce(v_name, 'la OC');
        end if;
        if v_order_fin.amount is not null and v_amount > v_order_fin.amount then
          raise exception 'El nuevo monto de % no puede superar el vigente', coalesce(v_name, 'la OC');
        end if;
        update sic_order_finance
        set approved_amount = coalesce(approved_amount, amount), amount = v_amount, updated_at = now()
        where order_id = v_order_id;
      end loop;

      -- Cada OC con faltante necesita su nuevo monto.
      select p.name into v_name
      from unnest(v_affected) a(order_id)
      join sic_orders o on o.id = a.order_id
      left join providers p on p.id = o.provider_id
      where not exists (select 1 from jsonb_array_elements(p_order_amounts) x where (x->>'order_id')::uuid = a.order_id)
      limit 1;
      if found then
        raise exception 'Falta el nuevo monto de %', coalesce(v_name, 'una OC');
      end if;
    end if;
  elsif p_new_amount is not null or p_order_amounts is not null then
    raise exception 'Esta SIC todavía no tiene monto cargado';
  end if;

  -- Lo que falta, en una SIC nueva que arranca en Compras (el jefe ya la aprobó en la original).
  if p_create_child then
    select prefix into v_prefix from plants where id = v_sic.plant_id;

    insert into sic_counters (plant_id, year, last_seq) values (v_sic.plant_id, v_year, 1)
    on conflict (plant_id, year) do update set last_seq = sic_counters.last_seq + 1
    returning last_seq into v_seq;

    v_code := 'SIC-' || v_prefix || '-' || v_year || '-' || lpad(v_seq::text, 4, '0');

    insert into sics (code, plant_id, year, sequence, requester_id, department, subject, description, project_id,
                      project_node_id, needed_by_date, currency, status, on_behalf_of, parent_sic_id)
    values (v_code, v_sic.plant_id, v_year, v_seq, v_sic.requester_id, v_sic.department, v_sic.subject,
            v_sic.description, v_sic.project_id, v_sic.project_node_id, v_sic.needed_by_date, v_sic.currency,
            'enviada', v_sic.on_behalf_of, v_sic.id)
    returning * into v_child;

    for v_item in select * from jsonb_array_elements(p_items)
    loop
      v_missing := nullif(v_item->>'missing_quantity', '')::numeric;
      if v_missing is null or v_missing <= 0 then continue; end if;
      v_pos := v_pos + 1;
      insert into sic_items (sic_id, position, description, quantity, specs, reference_link, requires_quality_cert)
      select v_child.id, v_pos, i.description, v_missing, i.specs, i.reference_link, i.requires_quality_cert
      from sic_items i where i.id = (v_item->>'item_id')::uuid;
    end loop;

    insert into sic_events (sic_id, actor_id, from_status, to_status, note)
    values (v_child.id, v_uid, null, 'enviada',
            'Faltante del proveedor en ' || v_sic.code || '. ' || v_text);

    v_text := v_text || '. Lo que falta se pide en ' || v_code;
  end if;

  perform sic_orders_sync(p_sic_id);

  -- Estado: con la OC emitida, si ya no queda nada por llegar, pasa a recibida.
  v_new_status := v_sic.status;
  if v_sic.status = 'orden_emitida' and v_all_done then
    v_new_status := 'recibida';
  end if;

  update sics set status = v_new_status, updated_at = now() where id = p_sic_id;

  v_note := 'Faltante del proveedor — ' || v_text;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := v_note || '. ' || btrim(p_note);
  end if;

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, v_uid, v_sic.status, v_new_status, v_note);

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end; $$;

create or replace function public.record_delivery(
  p_sic_id uuid,
  p_deliveries jsonb,
  p_note text default null,
  p_order_id uuid default null
)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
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
    if v_order.status = 'pendiente' then raise exception 'Esta orden de compra todavía no se emitió'; end if;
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
    -- Un servicio no se cuenta por cantidades: se da por recibido completo.
    update sic_items i set received_quantity = i.quantity - i.cancelled_quantity
    where i.sic_id = p_sic_id and i.review_status = 'activo'
      and (p_order_id is null or i.order_id = p_order_id)
      and (i.order_id is null or exists (select 1 from sic_orders o where o.id = i.order_id and o.status = 'emitida'));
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
        and (i.order_id is null or exists (select 1 from sic_orders o where o.id = i.order_id and o.status = 'emitida'))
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
end; $$;

drop policy sic_orders_select_panol on public.sic_orders;
create policy sic_orders_select_panol on public.sic_orders for select using (
  my_role() = 'panol' and not sic_orders.is_service
  and exists (select 1 from sics s where s.id = sic_orders.sic_id and not s.is_service
    and s.status in ('orden_emitida', 'recibida', 'cerrada')));

create or replace function public.sic_order_providers(p_sic_id uuid)
returns table (order_id uuid, provider_name text)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
begin
  if auth.uid() is null then return; end if;
  v_role := effective_role();
  select * into v_sic from sics where id = p_sic_id;
  if v_sic.id is null then return; end if;

  if not (
    v_role in ('admin', 'compras', 'gerencia')
    or is_jefe_of_plant(v_sic.plant_id)
    or (v_role = 'panol' and not v_sic.is_service and v_sic.status in ('orden_emitida', 'recibida', 'cerrada'))
  ) then
    return;
  end if;

  return query
    select o.id, p.name
    from sic_orders o join providers p on p.id = o.provider_id
    where o.sic_id = p_sic_id and (v_role <> 'panol' or not o.is_service);
end;
$$;
