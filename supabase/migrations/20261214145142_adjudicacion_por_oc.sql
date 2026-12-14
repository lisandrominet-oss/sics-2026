-- Adjudicación unificada: cada OC tiene su modalidad (cotización, cuenta corriente o compra directa).
--
-- Antes la modalidad era de toda la SIC: cuenta corriente y compra directa metían todos los artículos
-- en una sola OC (sic_orders_single) y no se podía, por ejemplo, comprar los bulones en cuenta corriente
-- y los tensores en compra directa con otro proveedor. Ahora Compras adjudica en un solo paso (award_sic):
-- una OC por proveedor, cada una con su modalidad, sus artículos y su monto (cuenta corriente sin monto).
--
-- Circuito (decisión 2026-12-14): la SIC sigue el camino más exigente de sus OC.
--   · alguna OC por cotización → validación técnica (después technical_review decide Gerencia por el total);
--   · sin cotización y con directas → Gerencia si el total supera el tope o es USD; si no, aprobada;
--   · todo cuenta corriente → aprobada (sin tope, D1).
-- El tope se mide sobre el total de la SIC (suma de las OC con monto).
--
-- sics.purchase_type queda como resumen: la modalidad de sus OC, o 'mixta' si hay varias.
-- submit_quotes, classify_sic_current_account y classify_sic_direct quedan como envoltorios de
-- award_sic para el front desplegado mientras se publica el nuevo.

-- ───────────────────────── Esquema ─────────────────────────

alter table public.sic_orders add column purchase_type text not null default 'normal';
alter table public.sic_orders add constraint sic_orders_purchase_type_check
  check (purchase_type in ('normal', 'cuenta_corriente', 'directa'));
comment on column public.sic_orders.purchase_type is
  'Modalidad de la OC: normal (por cotización), cuenta_corriente o directa.';

update public.sic_orders o set purchase_type = s.purchase_type
from public.sics s where s.id = o.sic_id and s.purchase_type <> 'normal';

alter table public.sics drop constraint sics_purchase_type_check;
alter table public.sics add constraint sics_purchase_type_check
  check (purchase_type in ('normal', 'cuenta_corriente', 'directa', 'mixta'));

-- ───────────────────────── Resumen ─────────────────────────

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

  -- Total de la SIC = suma de las OC con monto. Las OC anuladas no suman.
  select sum(f.amount) into v_total
  from sic_order_finance f join sic_orders o on o.id = f.order_id
  where f.sic_id = p_sic_id and o.status <> 'anulada';
  if v_total is not null then
    insert into sic_finance (sic_id, final_amount) values (p_sic_id, v_total)
    on conflict (sic_id) do update set final_amount = excluded.final_amount, updated_at = now();
  end if;

  -- Resumen en sics: proveedor si hay uno solo, números de OC, si todo es servicio y la modalidad.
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
                             s.purchase_type)
  where s.id = p_sic_id;
end;
$$;
revoke all on function public.sic_orders_sync(uuid) from public, anon, authenticated;

-- ───────────────────────── Adjudicación ─────────────────────────

-- p_orders: [{ "purchase_type": "normal"|"cuenta_corriente"|"directa", "provider_id": uuid|null,
--              "amount": numeric|null, "item_ids": [uuid, ...] }, ...]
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

-- ───────────────────────── Firmas viejas (envoltorios) ─────────────────────────

-- Todos los artículos activos de la SIC, para las firmas de una sola OC.
create or replace function public.sic_active_item_ids(p_sic_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$ select coalesce(jsonb_agg(id), '[]'::jsonb) from sic_items where sic_id = p_sic_id and review_status = 'activo'; $$;
revoke all on function public.sic_active_item_ids(uuid) from public, anon, authenticated;

create or replace function public.submit_quotes(
  p_sic_id uuid,
  p_final_amount numeric default null,
  p_note text default null,
  p_orders jsonb default null
)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_sic sics;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if effective_role() is null or effective_role() not in ('compras', 'admin') then
    raise exception 'Solo Compras puede enviar las cotizaciones';
  end if;
  select * into v_sic from sics where id = p_sic_id;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'cotizando' then
    raise exception 'La SIC no está en estado "cotizando"';
  end if;

  if p_orders is null then
    -- Front muy viejo: monto único sin proveedor (se elige al emitir).
    if p_final_amount is null or p_final_amount <= 0 then
      raise exception 'El monto final es obligatorio y debe ser mayor a cero';
    end if;
    perform sic_orders_single(p_sic_id, null, p_final_amount);
    perform sic_orders_sync(p_sic_id);
    update sics set status = 'pendiente_validacion_tecnica', updated_at = now() where id = p_sic_id;
    insert into sic_events (sic_id, actor_id, from_status, to_status, note)
    values (p_sic_id, auth.uid(), v_sic.status, 'pendiente_validacion_tecnica', nullif(btrim(coalesce(p_note, '')), ''));
    select * into v_sic from sics where id = p_sic_id;
    return v_sic;
  end if;

  return award_sic(
    p_sic_id,
    (select jsonb_agg(o || '{"purchase_type": "normal"}'::jsonb) from jsonb_array_elements(p_orders) o),
    p_note
  );
end;
$$;

create or replace function public.classify_sic_current_account(p_sic_id uuid, p_provider_id uuid, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  return award_sic(
    p_sic_id,
    jsonb_build_array(jsonb_build_object(
      'purchase_type', 'cuenta_corriente', 'provider_id', p_provider_id, 'item_ids', sic_active_item_ids(p_sic_id))),
    p_note
  );
end;
$$;

create or replace function public.classify_sic_direct(p_sic_id uuid, p_amount numeric, p_provider_id uuid default null, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  return award_sic(
    p_sic_id,
    jsonb_build_array(jsonb_build_object(
      'purchase_type', 'directa', 'provider_id', p_provider_id, 'amount', p_amount,
      'item_ids', sic_active_item_ids(p_sic_id))),
    p_note
  );
end;
$$;

-- ───────────────────────── Rehacer la adjudicación ─────────────────────────

-- Antes de emitir cualquier OC, Compras puede volver a cotización para rehacer la adjudicación.
-- (Mantiene el nombre viejo por compatibilidad; en la interfaz es "Rehacer adjudicación".)
create or replace function public.revert_sic_to_normal(p_sic_id uuid, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede rehacer la adjudicación';
  end if;
  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'aprobada'
     or exists (select 1 from sic_orders where sic_id = p_sic_id and status in ('emitida', 'recibida')) then
    raise exception 'Solo se puede rehacer la adjudicación antes de emitir las órdenes de compra';
  end if;

  delete from sic_orders where sic_id = p_sic_id and status = 'pendiente';
  update sic_finance set final_amount = null, updated_at = now() where sic_id = p_sic_id;
  update sics
  set purchase_type = 'normal', provider_id = null, po_number = null, status = 'cotizando', updated_at = now()
  where id = p_sic_id;

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (
    p_sic_id, auth.uid(), v_sic.status, 'cotizando',
    'Adjudicación deshecha para rehacerla'
      || case when nullif(btrim(coalesce(p_note, '')), '') is not null then '. ' || btrim(p_note) else '' end
  );
  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$$;

-- ───────────────────────── Monto de las OC de cuenta corriente ─────────────────────────

create or replace function public.set_order_amount(p_order_id uuid, p_amount numeric, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_order sic_orders;
  v_sic sics;
  v_name text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede cargar el monto';
  end if;
  if p_amount is null or p_amount < 0 then raise exception 'Monto inválido'; end if;

  select * into v_order from sic_orders where id = p_order_id;
  if v_order is null then raise exception 'Orden de compra no encontrada'; end if;
  select * into v_sic from sics where id = v_order.sic_id for update;
  if v_order.purchase_type <> 'cuenta_corriente' then
    raise exception 'El monto se carga después solo en las OC de cuenta corriente';
  end if;
  if v_order.status not in ('emitida', 'recibida') or v_sic.status not in ('orden_emitida', 'recibida') then
    raise exception 'El monto se carga con la orden emitida o recibida';
  end if;

  insert into sic_order_finance (order_id, sic_id, amount) values (p_order_id, v_sic.id, p_amount)
  on conflict (order_id) do update set amount = excluded.amount, updated_at = now();
  perform sic_orders_sync(v_sic.id);
  update sics set updated_at = now() where id = v_sic.id;

  select name into v_name from providers where id = v_order.provider_id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (
    v_sic.id, auth.uid(), v_sic.status, v_sic.status,
    'Monto cargado' || case when v_name is not null and sic_orders_count(v_sic.id) > 1 then ' · ' || v_name else '' end
      || case when nullif(btrim(coalesce(p_note, '')), '') is not null then '. ' || btrim(p_note) else '' end
  );

  select * into v_sic from sics where id = v_sic.id;
  return v_sic;
end;
$$;
revoke all on function public.set_order_amount(uuid, numeric, text) from public, anon;
grant execute on function public.set_order_amount(uuid, numeric, text) to authenticated;

-- Firma vieja (una sola OC de cuenta corriente).
create or replace function public.set_sic_current_account_amount(p_sic_id uuid, p_amount numeric, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order_id uuid;
begin
  if (select count(*) from sic_orders where sic_id = p_sic_id and purchase_type = 'cuenta_corriente' and status <> 'anulada') > 1 then
    raise exception 'La SIC tiene varias OC de cuenta corriente: cargá el monto en cada una';
  end if;
  select id into v_order_id from sic_orders
  where sic_id = p_sic_id and purchase_type = 'cuenta_corriente' and status <> 'anulada'
  order by position limit 1;
  if v_order_id is null then raise exception 'La SIC no tiene una OC de cuenta corriente'; end if;
  return set_order_amount(v_order_id, p_amount, p_note);
end;
$$;

-- ───────────────────────── Emisión y cierre ─────────────────────────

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

  if p_provider_id is not null and p_provider_id is distinct from v_order.provider_id then
    if v_order.provider_id is not null then
      raise exception 'El proveedor de esta OC se eligió en la adjudicación';
    end if;
    select * into v_provider from providers where id = p_provider_id;
    if v_provider is null then raise exception 'Proveedor no encontrado'; end if;
    if not v_provider.active then raise exception 'El proveedor está archivado'; end if;
    if exists (select 1 from sic_orders where sic_id = v_sic.id and provider_id = p_provider_id and id <> p_order_id) then
      raise exception 'Ese proveedor ya tiene otra OC en esta SIC';
    end if;
    v_order.provider_id := p_provider_id;
  end if;
  -- Solo la compra directa puede emitirse sin proveedor.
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
$$;

-- Cierre: por cada OC de la que llegó algo, cuenta corriente pide el monto y el resto la factura.
create or replace function public.close_sic(p_sic_id uuid, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
  v_multi boolean;
  v_name text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede cerrar la SIC';
  end if;
  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'recibida' then
    raise exception 'La SIC no está en estado "recibida"';
  end if;

  if exists (select 1 from sic_orders where sic_id = p_sic_id) then
    v_multi := sic_orders_count(p_sic_id) > 1;

    select coalesce(p.name, 'una OC') into v_name
    from sic_orders o left join providers p on p.id = o.provider_id
    where o.sic_id = p_sic_id and o.status <> 'anulada' and o.purchase_type = 'cuenta_corriente'
      and exists (select 1 from sic_items i where i.order_id = o.id and i.received_quantity > 0)
      and not exists (select 1 from sic_order_finance f where f.order_id = o.id and f.amount is not null)
    order by o.position
    limit 1;
    if found then
      raise exception '%', case when v_multi then 'Cargá el monto de ' || v_name else 'Cargá el monto de la compra' end
        || ' antes de cerrar la SIC';
    end if;

    select coalesce(p.name, 'una OC') into v_name
    from sic_orders o left join providers p on p.id = o.provider_id
    where o.sic_id = p_sic_id and o.status <> 'anulada' and o.purchase_type <> 'cuenta_corriente'
      and exists (select 1 from sic_items i where i.order_id = o.id and i.received_quantity > 0)
      and not exists (select 1 from sic_files f where f.sic_id = p_sic_id and f.file_type = 'factura'
                      and (f.order_id = o.id or (f.order_id is null and not v_multi)))
    order by o.position
    limit 1;
    if found then
      raise exception 'Falta la factura de %', v_name;
    end if;
  elsif v_sic.purchase_type = 'cuenta_corriente' then
    if not exists (select 1 from sic_finance where sic_id = p_sic_id and final_amount is not null) then
      raise exception 'Cargá el monto de la compra antes de cerrar la SIC';
    end if;
  elsif not exists (select 1 from sic_files where sic_id = p_sic_id and file_type = 'factura') then
    raise exception 'Debe subir la factura antes de cerrar la SIC';
  end if;

  update sics set status = 'cerrada', updated_at = now() where id = p_sic_id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, auth.uid(), v_sic.status, 'cerrada', p_note);
  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$$;
