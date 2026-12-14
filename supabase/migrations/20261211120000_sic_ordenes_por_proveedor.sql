-- SIC con varios proveedores: una SIC, varias órdenes de compra (una por proveedor).
--
-- Modelo de los ERP (SAP ME59N, Oracle AutoCreate, Coupa, Ariba, NetSuite): la SIC es la demanda y se
-- aprueba completa (el tope de Gerencia se mide sobre el total); cada artículo se adjudica a un proveedor
-- y por cada proveedor hay una OC que se emite, se recibe y se factura por separado.
--
-- Compatibilidad: las firmas viejas (submit_quotes con monto único, issue_po por SIC, record_delivery y
-- attach_file sin OC) siguen funcionando y crean una OC única, para que el front desplegado no se rompa
-- entre que se aplica esta migración y se despliega el nuevo. sics.provider_id / po_number / is_service
-- quedan como resumen que mantiene sic_orders_sync() y se podrán borrar más adelante.

-- ───────────────────────── Tablas ─────────────────────────

create table public.sic_orders (
  id uuid primary key default gen_random_uuid(),
  sic_id uuid not null references public.sics(id) on delete cascade,
  position int not null,
  provider_id uuid references public.providers(id),
  po_number text,
  status text not null default 'pendiente'
    check (status in ('pendiente', 'emitida', 'recibida', 'anulada')),
  is_service boolean not null default false,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  unique (sic_id, position)
);
comment on table public.sic_orders is
  'Órdenes de compra de una SIC: una por proveedor. pendiente → emitida → recibida; anulada si el faltante cubrió todo antes de emitirla.';
create index sic_orders_sic_id_idx on public.sic_orders (sic_id);
create unique index sic_orders_sic_provider_uidx on public.sic_orders (sic_id, provider_id) where provider_id is not null;

-- Montos privados de cada OC (mismo criterio de lectura que sic_finance).
create table public.sic_order_finance (
  order_id uuid primary key references public.sic_orders(id) on delete cascade,
  sic_id uuid not null references public.sics(id) on delete cascade,
  amount numeric,
  approved_amount numeric,
  updated_at timestamptz not null default now()
);
create index sic_order_finance_sic_id_idx on public.sic_order_finance (sic_id);

alter table public.sic_items add column order_id uuid references public.sic_orders(id) on delete set null;
create index sic_items_order_id_idx on public.sic_items (order_id);

alter table public.sic_files add column order_id uuid references public.sic_orders(id) on delete set null;
create index sic_files_order_id_idx on public.sic_files (order_id);

-- ───────────────────────── RLS ─────────────────────────

alter table public.sic_orders enable row level security;
alter table public.sic_order_finance enable row level security;

-- Mismas reglas de lectura que sic_items.
create policy sic_orders_admin_write on public.sic_orders for all
  using (my_role() = 'admin') with check (my_role() = 'admin');
create policy sic_orders_select on public.sic_orders for select using (
  exists (select 1 from sics s where s.id = sic_orders.sic_id
          and (my_role() in ('admin', 'compras', 'gerencia') or s.requester_id = auth.uid())));
create policy sic_orders_select_area on public.sic_orders for select to authenticated using (
  exists (select 1 from sics s where s.id = sic_orders.sic_id and is_area_member_of_plant(s.plant_id)));
create policy sic_orders_select_all_module on public.sic_orders for select to authenticated using (
  (select has_module('ver-todas-sic')));
create policy sic_orders_select_panol on public.sic_orders for select using (
  my_role() = 'panol' and exists (select 1 from sics s where s.id = sic_orders.sic_id and not s.is_service
    and s.status in ('orden_emitida', 'recibida', 'cerrada')));

create policy sic_order_finance_admin_write on public.sic_order_finance for all
  using (my_role() = 'admin') with check (my_role() = 'admin');
create policy sic_order_finance_select on public.sic_order_finance for select using (can_read_sic_finance(sic_id));

-- ───────────────────────── Datos existentes ─────────────────────────
-- Toda SIC que ya pasó la cotización recibe una OC única con todos sus artículos activos.

insert into public.sic_orders (sic_id, position, provider_id, po_number, status, is_service, issued_at)
select s.id, 1, s.provider_id, s.po_number,
       case when s.status in ('pendiente_validacion_tecnica', 'pendiente_aprobacion_gerencia', 'aprobada') then 'pendiente'
            when s.status = 'orden_emitida' then 'emitida'
            else 'recibida' end,
       s.is_service,
       case when s.status in ('orden_emitida', 'recibida', 'cerrada') then
         (select max(e.created_at) from sic_events e where e.sic_id = s.id and e.to_status = 'orden_emitida')
       end
from public.sics s
where s.status in ('pendiente_validacion_tecnica', 'pendiente_aprobacion_gerencia', 'aprobada',
                   'orden_emitida', 'recibida', 'cerrada');

update public.sic_items i set order_id = o.id
from public.sic_orders o
where o.sic_id = i.sic_id and i.review_status = 'activo';

insert into public.sic_order_finance (order_id, sic_id, amount, approved_amount)
select o.id, o.sic_id, f.final_amount, f.approved_amount
from public.sic_orders o join public.sic_finance f on f.sic_id = o.sic_id;

update public.sic_files fl set order_id = o.id
from public.sic_orders o
where o.sic_id = fl.sic_id and fl.file_type in ('orden_compra', 'remito', 'factura');

-- ───────────────────────── Ayudantes internos ─────────────────────────

-- Recalcula lo que depende de las OC: estado de cada OC, total de la SIC y el resumen en sics.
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
  select sum(amount) into v_total from sic_order_finance where sic_id = p_sic_id;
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
revoke all on function public.sic_orders_sync(uuid) from public, anon, authenticated;

-- Reemplaza las OC pendientes por una única OC con todos los artículos activos.
create or replace function public.sic_orders_single(p_sic_id uuid, p_provider_id uuid, p_amount numeric)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order_id uuid;
begin
  delete from sic_orders where sic_id = p_sic_id and status = 'pendiente';
  insert into sic_orders (sic_id, position, provider_id)
  values (p_sic_id, coalesce((select max(position) from sic_orders where sic_id = p_sic_id), 0) + 1, p_provider_id)
  returning id into v_order_id;
  if p_amount is not null then
    insert into sic_order_finance (order_id, sic_id, amount) values (v_order_id, p_sic_id, p_amount);
  end if;
  update sic_items set order_id = v_order_id
  where sic_id = p_sic_id and review_status = 'activo' and order_id is null;
  return v_order_id;
end;
$$;
revoke all on function public.sic_orders_single(uuid, uuid, numeric) from public, anon, authenticated;

-- Cantidad de OC no anuladas (para mensajes y para aceptar archivos viejos sin OC).
create or replace function public.sic_orders_count(p_sic_id uuid)
returns int
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$ select count(*)::int from sic_orders where sic_id = p_sic_id and status <> 'anulada'; $$;
revoke all on function public.sic_orders_count(uuid) from public, anon, authenticated;

-- ───────────────────────── Historial ─────────────────────────

-- Nuevo tipo de evento: emisión de una OC cuando la SIC ya tenía otra emitida.
alter table public.sic_events drop constraint sic_events_kind_check;
alter table public.sic_events add constraint sic_events_kind_check
  check (kind = any (array['creada', 'estado', 'recepcion_parcial', 'faltante', 'monto', 'obra', 'edicion', 'orden']));

create or replace function public.sic_event_kind(p_from sic_status, p_to sic_status, p_note text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when p_from is null then 'creada'
    when coalesce(p_note, '') like 'Faltante del proveedor%' then 'faltante'
    when p_from = p_to and coalesce(p_note, '') like 'Monto cargado%' then 'monto'
    when p_from = p_to and coalesce(p_note, '') like 'Ítem de obra:%' then 'obra'
    when p_from = p_to and coalesce(p_note, '') like 'OC %emitida a %' then 'orden'
    when p_from = p_to and p_from = 'orden_emitida' then 'recepcion_parcial'
    when p_from = p_to then 'edicion'
    else 'estado'
  end;
$$;

-- ───────────────────────── Cotización ─────────────────────────

drop function public.submit_quotes(uuid, numeric, text);

-- p_orders: [{ "provider_id": uuid, "amount": numeric, "item_ids": [uuid, ...] }, ...]
-- Sin p_orders (front viejo): una OC sin proveedor con p_final_amount y todos los artículos.
create function public.submit_quotes(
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
  v_role user_role;
  v_sic sics;
  v_order jsonb;
  v_idx int := 0;
  v_order_id uuid;
  v_provider providers;
  v_amount numeric;
  v_item_id text;
  v_rows int;
  v_items int;
  v_missing int;
  v_summary text := '';
  v_note text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede enviar las cotizaciones';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'cotizando' then
    raise exception 'La SIC no está en estado "cotizando"';
  end if;

  if p_orders is null then
    if p_final_amount is null or p_final_amount <= 0 then
      raise exception 'El monto final es obligatorio y debe ser mayor a cero';
    end if;
    perform sic_orders_single(p_sic_id, null, p_final_amount);
  else
    if jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders) = 0 then
      raise exception 'Cargá al menos un proveedor';
    end if;
    if (select count(distinct o->>'provider_id') <> count(o->>'provider_id')
                 or count(*) filter (where nullif(o->>'provider_id', '') is null) > 0
        from jsonb_array_elements(p_orders) o) then
      if exists (select 1 from jsonb_array_elements(p_orders) o where nullif(o->>'provider_id', '') is null) then
        raise exception 'Falta elegir el proveedor de una OC';
      end if;
      raise exception 'Hay un proveedor repetido: juntá sus artículos en una sola OC';
    end if;

    delete from sic_orders where sic_id = p_sic_id and status = 'pendiente';

    for v_order in select * from jsonb_array_elements(p_orders)
    loop
      v_idx := v_idx + 1;
      if nullif(v_order->>'provider_id', '') is null then
        raise exception 'Falta elegir el proveedor de la OC %', v_idx;
      end if;
      select * into v_provider from providers where id = (v_order->>'provider_id')::uuid;
      if v_provider is null then raise exception 'Proveedor no encontrado'; end if;
      if not v_provider.active then raise exception 'El proveedor % está archivado', v_provider.name; end if;

      v_amount := nullif(v_order->>'amount', '')::numeric;
      if v_amount is null or v_amount <= 0 then
        raise exception 'Cargá el monto de %', v_provider.name;
      end if;
      if jsonb_typeof(v_order->'item_ids') <> 'array' or jsonb_array_length(v_order->'item_ids') = 0 then
        raise exception '% no tiene artículos asignados', v_provider.name;
      end if;

      insert into sic_orders (sic_id, position, provider_id)
      values (p_sic_id, v_idx, v_provider.id)
      returning id into v_order_id;
      insert into sic_order_finance (order_id, sic_id, amount) values (v_order_id, p_sic_id, v_amount);

      v_items := 0;
      for v_item_id in select * from jsonb_array_elements_text(v_order->'item_ids')
      loop
        update sic_items set order_id = v_order_id
        where id = v_item_id::uuid and sic_id = p_sic_id and review_status = 'activo' and order_id is null;
        get diagnostics v_rows = row_count;
        if v_rows = 0 then
          raise exception 'Un artículo está asignado a dos proveedores o no pertenece a esta SIC';
        end if;
        v_items := v_items + 1;
      end loop;

      v_summary := v_summary || case when v_idx > 1 then '; ' else '' end
        || v_provider.name || ' (' || v_items || case when v_items = 1 then ' artículo)' else ' artículos)' end;
    end loop;

    select count(*) into v_missing from sic_items
    where sic_id = p_sic_id and review_status = 'activo' and order_id is null;
    if v_missing > 0 then
      raise exception 'Falta asignar % % a un proveedor', v_missing,
        case when v_missing = 1 then 'artículo' else 'artículos' end;
    end if;
  end if;

  perform sic_orders_sync(p_sic_id);

  update sics set status = 'pendiente_validacion_tecnica', updated_at = now() where id = p_sic_id;

  v_note := case when v_summary <> '' then 'Adjudicada a ' || v_summary end;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_note := coalesce(v_note || '. ', '') || btrim(p_note);
  end if;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, auth.uid(), v_sic.status, 'pendiente_validacion_tecnica', v_note);

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$$;
revoke all on function public.submit_quotes(uuid, numeric, text, jsonb) from public, anon;
grant execute on function public.submit_quotes(uuid, numeric, text, jsonb) to authenticated;

-- ───────────────────────── Cuenta corriente y compra directa ─────────────────────────

create or replace function public.classify_sic_current_account(p_sic_id uuid, p_provider_id uuid, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
  v_provider providers;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede clasificar una SIC como cuenta corriente';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status not in ('enviada', 'cotizando') then
    raise exception 'Solo se puede clasificar una SIC enviada o en cotización';
  end if;

  select * into v_provider from providers where id = p_provider_id;
  if v_provider is null then raise exception 'Proveedor no encontrado'; end if;
  if not v_provider.active then raise exception 'El proveedor está archivado'; end if;
  if not v_provider.has_current_account then
    raise exception 'El proveedor no tiene cuenta corriente habilitada';
  end if;

  update sics
  set purchase_type = 'cuenta_corriente', provider_id = p_provider_id, status = 'aprobada', updated_at = now()
  where id = p_sic_id;

  perform sic_orders_single(p_sic_id, p_provider_id, null);
  perform sic_orders_sync(p_sic_id);

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (
    p_sic_id, auth.uid(), v_sic.status, 'aprobada',
    'Clasificada como cuenta corriente'
      || case when p_note is not null and btrim(p_note) <> '' then '. ' || p_note else '' end
  );

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end; $$;

create or replace function public.classify_sic_direct(p_sic_id uuid, p_amount numeric, p_provider_id uuid default null, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
  v_provider providers;
  v_new_status sic_status;
  v_threshold numeric;
  v_event_note text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede clasificar una SIC como compra directa';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El monto de la compra directa es obligatorio';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status not in ('enviada', 'cotizando') then
    raise exception 'Solo se puede clasificar una SIC enviada o en cotización';
  end if;

  if p_provider_id is not null then
    select * into v_provider from providers where id = p_provider_id;
    if v_provider is null then raise exception 'Proveedor no encontrado'; end if;
    if not v_provider.active then raise exception 'El proveedor está archivado'; end if;
  end if;

  if v_sic.currency = 'ARS' then
    select (value #>> '{}')::numeric into v_threshold from app_settings where key = 'gerencia_approval_threshold_ars';
    if p_amount > coalesce(v_threshold, 500000) then
      v_new_status := 'pendiente_aprobacion_gerencia';
    else
      v_new_status := 'aprobada';
    end if;
  else
    v_new_status := 'pendiente_aprobacion_gerencia';
  end if;

  update sics
  set purchase_type = 'directa', provider_id = p_provider_id,
      status = v_new_status, updated_at = now()
  where id = p_sic_id;

  perform sic_orders_single(p_sic_id, p_provider_id, p_amount);
  perform sic_orders_sync(p_sic_id);

  v_event_note := 'Clasificada como compra directa'
    || case when v_new_status = 'pendiente_aprobacion_gerencia' then '. Pasa a Gerencia' else '' end
    || case when p_note is not null and btrim(p_note) <> '' then '. ' || p_note else '' end;

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, auth.uid(), v_sic.status, v_new_status, v_event_note);

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$$;

create or replace function public.revert_sic_to_normal(p_sic_id uuid, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
  v_label text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede reclasificar una SIC';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.purchase_type not in ('cuenta_corriente', 'directa') or v_sic.status <> 'aprobada' then
    raise exception 'Solo se puede volver a compra normal antes de emitir la orden de compra';
  end if;

  v_label := case when v_sic.purchase_type = 'directa' then 'compra directa' else 'cuenta corriente' end;

  delete from sic_orders where sic_id = p_sic_id and status = 'pendiente';

  update sics
  set purchase_type = 'normal', provider_id = null, po_number = null, status = 'cotizando', updated_at = now()
  where id = p_sic_id;

  if v_sic.purchase_type = 'directa' then
    delete from sic_finance where sic_id = p_sic_id;
  end if;

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (
    p_sic_id, auth.uid(), v_sic.status, 'cotizando',
    'Reclasificada como compra normal (era ' || v_label || ')'
      || case when p_note is not null and btrim(p_note) <> '' then '. ' || p_note else '' end
  );

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$$;

create or replace function public.set_sic_current_account_amount(p_sic_id uuid, p_amount numeric, p_note text default null)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
  v_order_id uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede cargar el monto';
  end if;
  if p_amount is null or p_amount < 0 then raise exception 'Monto inválido'; end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.purchase_type <> 'cuenta_corriente' then
    raise exception 'La SIC no es de cuenta corriente';
  end if;
  if v_sic.status not in ('orden_emitida', 'recibida') then
    raise exception 'El monto se carga con la orden emitida o recibida';
  end if;

  insert into sic_finance (sic_id, final_amount) values (p_sic_id, p_amount)
  on conflict (sic_id) do update set final_amount = excluded.final_amount, updated_at = now();

  -- Cuenta corriente tiene una sola OC: su monto es el de la SIC.
  select id into v_order_id from sic_orders where sic_id = p_sic_id and status <> 'anulada' order by position limit 1;
  if v_order_id is not null then
    insert into sic_order_finance (order_id, sic_id, amount) values (v_order_id, p_sic_id, p_amount)
    on conflict (order_id) do update set amount = excluded.amount, updated_at = now();
  end if;

  update sics set updated_at = now() where id = p_sic_id;

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (
    p_sic_id, auth.uid(), v_sic.status, v_sic.status,
    'Monto cargado'
      || case when p_note is not null and btrim(p_note) <> '' then '. ' || p_note else '' end
  );

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end; $$;

-- ───────────────────────── Emisión de OC ─────────────────────────

-- Emite una OC. La SIC pasa a "orden emitida" con la primera.
create function public.issue_order(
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
  if v_order.provider_id is null then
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

  v_note := 'OC ' || coalesce(v_order.po_number || ' ', '') || 'emitida a ' || v_provider.name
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
revoke all on function public.issue_order(uuid, text, boolean, uuid, text) from public, anon;
grant execute on function public.issue_order(uuid, text, boolean, uuid, text) to authenticated;

-- Firma vieja (front anterior): emite de una vez todas las OC pendientes de la SIC.
create or replace function public.issue_po(p_sic_id uuid, p_po_number text default null, p_note text default null, p_is_service boolean default false)
returns sics
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_sic sics;
  v_amount numeric;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede emitir la orden de compra';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'aprobada' then
    raise exception 'La SIC no está aprobada';
  end if;

  if not exists (select 1 from sic_orders where sic_id = p_sic_id) then
    select final_amount into v_amount from sic_finance where sic_id = p_sic_id;
    perform sic_orders_single(p_sic_id, v_sic.provider_id, v_amount);
  end if;

  update sic_orders
  set status = 'emitida', po_number = coalesce(nullif(btrim(coalesce(p_po_number, '')), ''), po_number),
      is_service = coalesce(p_is_service, false), issued_at = now()
  where sic_id = p_sic_id and status = 'pendiente';

  update sics set status = 'orden_emitida', updated_at = now() where id = p_sic_id;
  perform sic_orders_sync(p_sic_id);

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (
    p_sic_id, auth.uid(), v_sic.status, 'orden_emitida',
    coalesce(
      p_note,
      case when coalesce(p_is_service, false) then 'Es un servicio: la recepción la registra Compras' end
    )
  );

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end; $$;

-- ───────────────────────── Archivos ─────────────────────────

drop function public.attach_file(uuid, sic_file_type, text, text, uuid);

create function public.attach_file(
  p_sic_id uuid,
  p_file_type sic_file_type,
  p_storage_path text,
  p_file_name text,
  p_item_id uuid default null,
  p_order_id uuid default null
)
returns sic_files
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_role user_role;
  v_file sic_files;
  v_requester_id uuid;
  v_status sic_status;
  v_is_service boolean;
  v_order sic_orders;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null then raise exception 'Usuario no habilitado'; end if;

  select requester_id, status, is_service into v_requester_id, v_status, v_is_service from sics where id = p_sic_id;
  if v_requester_id is null then raise exception 'SIC no encontrada'; end if;

  if p_item_id is not null and not exists (select 1 from sic_items where id = p_item_id and sic_id = p_sic_id) then
    raise exception 'El artículo no pertenece a esta SIC';
  end if;

  if p_order_id is not null then
    select * into v_order from sic_orders where id = p_order_id and sic_id = p_sic_id;
    if v_order is null then raise exception 'La orden de compra no pertenece a esta SIC'; end if;
    if p_file_type not in ('orden_compra', 'remito', 'factura') then
      raise exception 'Solo la OC, el remito y la factura se asocian a una orden de compra';
    end if;
  end if;

  if p_file_type in ('cotizacion','comparacion','orden_compra') and v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede subir este tipo de archivo';
  end if;
  if p_file_type = 'remito' and v_role not in ('panol','compras','admin') then
    raise exception 'Solo Pañol o Compras pueden subir el remito';
  end if;
  if p_file_type = 'remito' and v_role = 'panol' then
    if v_status <> 'orden_emitida'
       or (v_order.id is not null and (v_order.status <> 'emitida' or v_order.is_service))
       or (v_order.id is null and v_is_service) then
      raise exception 'Pañol solo sube el remito de bienes con orden emitida';
    end if;
  end if;
  if p_file_type = 'factura' and v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede subir la factura';
  end if;
  if p_file_type = 'referencia' and v_role <> 'admin' and auth.uid() <> v_requester_id then
    raise exception 'Solo quien solicitó la SIC puede subir archivos de referencia';
  end if;
  if p_file_type = 'certificado_calidad' and v_role not in ('compras','admin') then
    raise exception 'Solo Compras puede subir el certificado de calidad';
  end if;
  if p_file_type = 'otro' and v_role not in ('compras','admin') then
    raise exception 'Rol sin permiso para subir este archivo';
  end if;

  insert into sic_files (sic_id, uploaded_by, file_type, storage_path, file_name, item_id, order_id)
  values (p_sic_id, auth.uid(), p_file_type, p_storage_path, p_file_name, p_item_id, p_order_id)
  returning * into v_file;

  return v_file;
end; $$;
revoke all on function public.attach_file(uuid, sic_file_type, text, text, uuid, uuid) from public, anon;
grant execute on function public.attach_file(uuid, sic_file_type, text, text, uuid, uuid) to authenticated;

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
    if v_role not in ('compras','admin') or v_sic.status <> 'cotizando' then
      raise exception 'No se puede eliminar este archivo en el estado actual';
    end if;
  elsif v_file.file_type = 'orden_compra' then
    -- Mientras su OC no se emitió (o, sin OC, mientras la SIC sigue aprobada).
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

-- ───────────────────────── Recepción ─────────────────────────

drop function public.record_delivery(uuid, jsonb, text);

-- Con p_order_id se recibe una OC; sin él (front viejo), la SIC entera como antes.
create function public.record_delivery(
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
        and (i.order_id is null or exists (select 1 from sic_orders o where o.id = i.order_id and o.status = 'emitida'));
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
revoke all on function public.record_delivery(uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.record_delivery(uuid, jsonb, text, uuid) to authenticated;

-- ───────────────────────── Faltante del proveedor ─────────────────────────

drop function public.register_shortfall(uuid, jsonb, numeric, boolean, text);

-- p_order_amounts: [{ "order_id": uuid, "amount": numeric }] — nuevo monto de cada OC con faltante.
-- Con una sola OC alcanza p_new_amount (firma vieja).
create function public.register_shortfall(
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
        if v_amount is null or v_amount <= 0 then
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
revoke all on function public.register_shortfall(uuid, jsonb, numeric, boolean, text, jsonb) from public, anon;
grant execute on function public.register_shortfall(uuid, jsonb, numeric, boolean, text, jsonb) to authenticated;

-- ───────────────────────── Cierre ─────────────────────────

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

  if v_sic.purchase_type = 'cuenta_corriente' then
    if not exists (select 1 from sic_finance where sic_id = p_sic_id and final_amount is not null) then
      raise exception 'Cargá el monto de la compra antes de cerrar la SIC';
    end if;
  elsif exists (select 1 from sic_orders where sic_id = p_sic_id) then
    -- Una factura por cada OC de la que llegó algo.
    v_multi := sic_orders_count(p_sic_id) > 1;
    select coalesce(p.name, 'una OC') into v_name
    from sic_orders o left join providers p on p.id = o.provider_id
    where o.sic_id = p_sic_id and o.status <> 'anulada'
      and exists (select 1 from sic_items i where i.order_id = o.id and i.received_quantity > 0)
      and not exists (select 1 from sic_files f where f.sic_id = p_sic_id and f.file_type = 'factura'
                      and (f.order_id = o.id or (f.order_id is null and not v_multi)))
    order by o.position
    limit 1;
    if found then
      raise exception 'Falta la factura de %', v_name;
    end if;
  elsif not exists (select 1 from sic_files where sic_id = p_sic_id and file_type = 'factura') then
    raise exception 'Debe subir la factura antes de cerrar la SIC';
  end if;

  update sics set status = 'cerrada', updated_at = now() where id = p_sic_id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, auth.uid(), v_sic.status, 'cerrada', p_note);

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end; $$;
