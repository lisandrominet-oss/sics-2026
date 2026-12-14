-- Retrocesos, bloque A: deshacer antes de emitir la OC (todavía no hay compromiso con el proveedor).
--   * reopen_rejected_sic: un rechazo por error se reabre con motivo; vuelve a la bandeja de quien rechazó.
--   * gerencia_return_sic: Gerencia devuelve la SIC a Compras (cotizando) en vez de rechazarla.
--   * revert_sic_to_normal: Compras rehace la adjudicación también mientras espera validación o Gerencia.
-- Tipos de evento nuevos (se pasan explícitos desde las RPC; el trigger solo completa cuando viene vacío).

alter table public.sic_events drop constraint if exists sic_events_kind_check;
alter table public.sic_events add constraint sic_events_kind_check
  check (kind in ('creada', 'estado', 'recepcion_parcial', 'faltante', 'monto', 'obra', 'edicion', 'orden',
                  'reapertura', 'devuelta', 'correccion', 'devolucion', 'anulacion_oc', 'archivo'));

-- Momento del rechazo de cada artículo, para reactivar solo los de la revisión que se reabre.
alter table public.sic_items add column if not exists rejected_at timestamptz;

-- review_sic_items: igual que antes, más rejected_at en los artículos rechazados.
create or replace function public.review_sic_items(p_sic_id uuid, p_decisions jsonb, p_note text default null::text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_sic sics;
  v_child sics;
  v_stage text;
  v_label text;
  v_adv_status sic_status;
  v_rej_status sic_status;
  v_new_status sic_status;
  v_n_active int;
  v_n_dec int;
  v_n_missing int;
  v_n_acc int;
  v_n_obs int;
  v_n_rej int;
  v_year int := extract(year from now())::int;
  v_seq int;
  v_prefix text;
  v_code text;
  v_obs_text text;
  v_rej_text text;
  v_event_note text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null then raise exception 'Usuario no habilitado'; end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;

  if v_sic.status = 'pendiente_aprobacion_jefe' then
    v_stage := 'jefe';
    v_label := 'jefe de área';
    v_adv_status := 'enviada';
    v_rej_status := 'rechazada_jefe';
    if v_role <> 'admin' then
      if v_role <> 'area' or not exists (
        select 1 from profiles p where p.id = v_uid and p.active and p.plant_id = v_sic.plant_id
      ) then
        raise exception 'Solo un jefe del área de la SIC puede revisarla';
      end if;
    end if;
  elsif v_sic.status = 'enviada' then
    v_stage := 'compras';
    v_label := 'Compras';
    v_adv_status := 'cotizando';
    v_rej_status := 'rechazada_compras';
    if v_role not in ('compras', 'admin') then
      raise exception 'Solo Compras puede revisar la SIC';
    end if;
  else
    raise exception 'La SIC no está pendiente de revisión';
  end if;

  if jsonb_typeof(p_decisions) is distinct from 'array' then
    raise exception 'Decisiones inválidas';
  end if;

  select count(*) into v_n_active from sic_items where sic_id = p_sic_id and review_status = 'activo';
  select count(*) into v_n_dec from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text);
  select count(*) into v_n_missing
  from sic_items i
  where i.sic_id = p_sic_id and i.review_status = 'activo'
    and not exists (
      select 1 from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
      where d.item_id = i.id
    );
  if v_n_dec <> v_n_active or v_n_missing > 0 then
    raise exception 'Debe decidir sobre todos los artículos de la SIC';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
    where d.decision is null or d.decision not in ('aceptar', 'observar', 'rechazar')
  ) then
    raise exception 'Decisión inválida';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
    where d.decision in ('observar', 'rechazar') and (d.note is null or btrim(d.note) = '')
  ) then
    raise exception 'Debe indicar el motivo de cada artículo observado o rechazado';
  end if;

  select
    count(*) filter (where d.decision = 'aceptar'),
    count(*) filter (where d.decision = 'observar'),
    count(*) filter (where d.decision = 'rechazar')
  into v_n_acc, v_n_obs, v_n_rej
  from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text);

  select string_agg('«' || i.description || '»: ' || btrim(d.note), '; ' order by i.position)
  into v_obs_text
  from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
  join sic_items i on i.id = d.item_id
  where d.decision = 'observar';

  select string_agg('«' || i.description || '»: ' || btrim(d.note), '; ' order by i.position)
  into v_rej_text
  from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
  join sic_items i on i.id = d.item_id
  where d.decision = 'rechazar';

  if v_n_acc = 0 and v_n_obs = 0 then
    v_new_status := v_rej_status;
  elsif v_n_acc = 0 then
    v_new_status := 'en_observacion';
  else
    v_new_status := v_adv_status;
  end if;

  update sic_items i
  set review_status = 'rechazado', review_note = btrim(d.note), rejected_at = now()
  from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
  where d.item_id = i.id and d.decision = 'rechazar';

  update sic_items i
  set review_note = btrim(d.note)
  from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
  where d.item_id = i.id and d.decision = 'observar';

  if v_n_acc > 0 and v_n_obs > 0 then
    select prefix into v_prefix from plants where id = v_sic.plant_id;

    insert into sic_counters (plant_id, year, last_seq) values (v_sic.plant_id, v_year, 1)
    on conflict (plant_id, year) do update set last_seq = sic_counters.last_seq + 1
    returning last_seq into v_seq;

    v_code := 'SIC-' || v_prefix || '-' || v_year || '-' || lpad(v_seq::text, 4, '0');

    insert into sics (code, plant_id, year, sequence, requester_id, department, subject, project_id,
                      needed_by_date, currency, status, on_behalf_of, parent_sic_id)
    values (v_code, v_sic.plant_id, v_year, v_seq, v_sic.requester_id, v_sic.department, v_sic.subject,
            v_sic.project_id, v_sic.needed_by_date, v_sic.currency, 'en_observacion', v_sic.on_behalf_of, v_sic.id)
    returning * into v_child;

    update sic_items i
    set sic_id = v_child.id, position = r.rn::int
    from (
      select i2.id, row_number() over (order by i2.position) as rn
      from sic_items i2
      join jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text) on d.item_id = i2.id
      where d.decision = 'observar'
    ) r
    where i.id = r.id;

    update sic_files
    set sic_id = v_child.id
    where item_id in (
      select d.item_id from jsonb_to_recordset(p_decisions) as d(item_id uuid, decision text, note text)
      where d.decision = 'observar'
    );

    insert into sic_events (sic_id, actor_id, from_status, to_status, note)
    values (
      v_child.id, v_uid, null, 'en_observacion',
      'Desprendida de ' || v_sic.code || ' en la revisión por artículo (' || v_label || '). Artículos observados — ' || v_obs_text
    );
  end if;

  update sic_items i
  set position = r.rn::int
  from (
    select id, row_number() over (order by (review_status = 'rechazado'), position) as rn
    from sic_items where sic_id = p_sic_id
  ) r
  where i.id = r.id;

  update sics set status = v_new_status, updated_at = now() where id = p_sic_id;

  v_event_note := 'Revisión por artículo (' || v_label || '): '
    || v_n_acc || ' aprobado(s), ' || v_n_obs || ' observado(s), ' || v_n_rej || ' rechazado(s).';
  if v_child.id is not null then
    v_event_note := v_event_note || ' Los observados pasaron a ' || v_child.code || ' (' || v_obs_text || ').';
  elsif v_n_obs > 0 then
    v_event_note := v_event_note || ' Observados — ' || v_obs_text || '.';
  end if;
  if v_rej_text is not null then
    v_event_note := v_event_note || ' Rechazados — ' || v_rej_text || '.';
  end if;
  if p_note is not null and btrim(p_note) <> '' then
    v_event_note := v_event_note || ' ' || btrim(p_note);
  end if;

  insert into sic_events (sic_id, actor_id, from_status, to_status, note)
  values (p_sic_id, v_uid, v_sic.status, v_new_status, v_event_note);

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

-- Reabrir un rechazo hecho por error. La SIC vuelve a la bandeja de quien la rechazó, que decide de nuevo.
create or replace function public.reopen_rejected_sic(p_sic_id uuid, p_note text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_sic sics;
  v_back sic_status;
  v_rejected_at timestamptz;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null then raise exception 'Usuario no habilitado'; end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Tenés que indicar por qué se reabre';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;

  if v_sic.status = 'rechazada_jefe' then
    v_back := 'pendiente_aprobacion_jefe';
    if v_role <> 'admin' and (v_role <> 'area' or not exists (
      select 1 from profiles p where p.id = v_uid and p.active and p.plant_id = v_sic.plant_id
    )) then
      raise exception 'Solo un jefe del área de la SIC puede reabrir su rechazo';
    end if;
  elsif v_sic.status = 'rechazada_compras' then
    v_back := 'enviada';
    if v_role not in ('compras', 'admin') then
      raise exception 'Solo Compras puede reabrir su rechazo';
    end if;
  elsif v_sic.status = 'rechazada_gerencia' then
    v_back := 'pendiente_aprobacion_gerencia';
    if v_role not in ('gerencia', 'admin') then
      raise exception 'Solo Gerencia puede reabrir su rechazo';
    end if;
  else
    raise exception 'Solo se puede reabrir una SIC rechazada';
  end if;

  -- Artículos rechazados en esa misma revisión (no los de una revisión anterior).
  select max(created_at) into v_rejected_at from sic_events where sic_id = p_sic_id and to_status = v_sic.status;
  update sic_items
  set review_status = 'activo', review_note = null, rejected_at = null
  where sic_id = p_sic_id and review_status = 'rechazado' and rejected_at >= v_rejected_at;

  -- Rechazos anteriores a que existiera rejected_at: si no quedó nada activo, se reactiva todo.
  if not exists (select 1 from sic_items where sic_id = p_sic_id and review_status = 'activo') then
    update sic_items set review_status = 'activo', review_note = null, rejected_at = null
    where sic_id = p_sic_id and review_status = 'rechazado';
  end if;

  update sics set status = v_back, updated_at = now() where id = p_sic_id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (p_sic_id, v_uid, v_sic.status, v_back, 'Rechazo reabierto. ' || btrim(p_note), 'reapertura');

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

-- Gerencia devuelve la SIC a Compras para corregir (monto, proveedor). Las OC sin emitir quedan como
-- borrador de la adjudicación: Compras las edita y vuelve a adjudicar.
create or replace function public.gerencia_return_sic(p_sic_id uuid, p_note text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role user_role;
  v_sic sics;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('gerencia', 'admin') then
    raise exception 'Solo Gerencia puede devolver la SIC a Compras';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá qué tiene que corregir Compras';
  end if;
  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status <> 'pendiente_aprobacion_gerencia' then
    raise exception 'La SIC no está pendiente de aprobación de Gerencia';
  end if;

  update sics set status = 'cotizando', updated_at = now() where id = p_sic_id;
  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (p_sic_id, auth.uid(), v_sic.status, 'cotizando', 'Devuelta a Compras. ' || btrim(p_note), 'devuelta');

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

-- Rehacer la adjudicación: también mientras espera validación técnica o Gerencia.
-- Se bloquea solo si hay un faltante real (cantidades dadas de baja), no por una OC anulada.
create or replace function public.revert_sic_to_normal(p_sic_id uuid, p_note text default null::text)
 returns sics
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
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
  if v_sic.status not in ('aprobada', 'pendiente_validacion_tecnica', 'pendiente_aprobacion_gerencia')
     or exists (select 1 from sic_orders where sic_id = p_sic_id and status in ('emitida', 'recibida')) then
    raise exception 'Solo se puede rehacer la adjudicación antes de emitir las órdenes de compra';
  end if;
  if exists (select 1 from sic_items where sic_id = p_sic_id and cancelled_quantity > 0) then
    raise exception 'La SIC tiene un faltante registrado: no se puede rehacer la adjudicación';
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
$function$;

revoke all on function public.reopen_rejected_sic(uuid, text) from public, anon;
revoke all on function public.gerencia_return_sic(uuid, text) from public, anon;
grant execute on function public.reopen_rejected_sic(uuid, text) to authenticated;
grant execute on function public.gerencia_return_sic(uuid, text) to authenticated;
