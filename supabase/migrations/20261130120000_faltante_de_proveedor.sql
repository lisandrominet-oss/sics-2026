-- Faltante del proveedor: comprar menos de lo aprobado.
-- Caso: se aprobó comprar 100 y el proveedor solo tiene 25. Compras registra que 75 no se entregan,
-- carga el nuevo monto total (igual o menor, sin volver a Gerencia) y, si quiere, pide el faltante en una SIC nueva.
-- Se puede desde "aprobada" (antes de emitir la OC) y en "orden_emitida" (después de recibir una parte).

-- Lo que no se entrega se guarda aparte: la cantidad pedida (quantity) no se toca, así queda el historial.
alter table public.sic_items
  add column if not exists cancelled_quantity numeric not null default 0;

alter table public.sic_items
  drop constraint if exists sic_items_cancelled_quantity_check;
alter table public.sic_items
  add constraint sic_items_cancelled_quantity_check
  check (cancelled_quantity >= 0 and received_quantity + cancelled_quantity <= quantity);

-- Monto aprobado original: se guarda la primera vez que se ajusta el total. Mismas políticas de lectura que final_amount.
alter table public.sic_finance
  add column if not exists approved_amount numeric;

create or replace function public.register_shortfall(
  p_sic_id uuid,
  p_items jsonb,
  p_new_amount numeric default null,
  p_create_child boolean default false,
  p_note text default null
)
returns sics
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $function$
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

    v_pending := v_row.quantity - v_row.received_quantity - v_row.cancelled_quantity;
    if v_missing > v_pending then
      raise exception 'En "%" no pueden faltar % unidades: quedan % pendientes', v_row.description, v_missing, v_pending;
    end if;

    update sic_items set cancelled_quantity = cancelled_quantity + v_missing where id = v_row.id;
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

  -- Monto: igual o menor al vigente; el aprobado original se conserva.
  select final_amount into v_final from sic_finance where sic_id = p_sic_id;
  if v_final is not null then
    if p_new_amount is null or p_new_amount <= 0 then
      raise exception 'Cargá el nuevo monto final de la compra';
    end if;
    if p_new_amount > v_final then
      raise exception 'El nuevo monto no puede superar el monto aprobado';
    end if;
    update sic_finance
    set approved_amount = coalesce(approved_amount, final_amount),
        final_amount = p_new_amount,
        updated_at = now()
    where sic_id = p_sic_id;
  elsif p_new_amount is not null then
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
end; $function$;

-- Recepción: lo que no se entrega ya no se espera.
create or replace function public.record_delivery(p_sic_id uuid, p_deliveries jsonb, p_note text default null)
returns sics
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role user_role;
  v_sic sics;
  v_item jsonb;
  v_all_complete boolean;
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
  if v_role = 'panol' and v_sic.is_service then
    raise exception 'Los servicios los recibe Compras';
  end if;
  if not exists (select 1 from sic_files where sic_id = p_sic_id and file_type = 'remito') then
    raise exception 'Debe subir al menos un remito antes de registrar la recepción';
  end if;

  if v_sic.is_service then
    -- Un servicio no se cuenta por cantidades: se da por recibido completo.
    update sic_items set received_quantity = quantity - cancelled_quantity
    where sic_id = p_sic_id and review_status = 'activo';
    update sics set status = 'recibida', updated_at = now() where id = p_sic_id;
    insert into sic_events (sic_id, actor_id, from_status, to_status, note)
    values (p_sic_id, auth.uid(), 'orden_emitida', 'recibida', coalesce(p_note, 'Servicio recibido'));
  else
    for v_item in select * from jsonb_array_elements(p_deliveries)
    loop
      update sic_items
      set received_quantity = least(quantity - cancelled_quantity, received_quantity + (v_item->>'quantity_received')::numeric)
      where id = (v_item->>'item_id')::uuid and sic_id = p_sic_id and review_status = 'activo';
    end loop;

    select bool_and(received_quantity + cancelled_quantity >= quantity) into v_all_complete
    from sic_items where sic_id = p_sic_id and review_status = 'activo';

    if v_all_complete then
      update sics set status = 'recibida', updated_at = now() where id = p_sic_id;
      insert into sic_events (sic_id, actor_id, from_status, to_status, note)
      values (p_sic_id, auth.uid(), 'orden_emitida', 'recibida', coalesce(p_note, 'Recepción completa'));
    else
      update sics set updated_at = now() where id = p_sic_id;
      insert into sic_events (sic_id, actor_id, from_status, to_status, note)
      values (p_sic_id, auth.uid(), 'orden_emitida', 'orden_emitida', coalesce(p_note, 'Recepción parcial registrada'));
    end if;
  end if;

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end; $function$;
