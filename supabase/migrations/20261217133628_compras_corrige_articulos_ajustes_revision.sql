-- Ajustes de la revisión a compras_edit_sic_items:
--   * La descripción y las especificaciones guardadas se comparan normalizadas (espacios de más, specs ''),
--     así un artículo que nadie tocó no aparece como "cambiado" en el recorrido ni en el aviso.
--   * En el chat el motivo va primero, para que el corte a 2000 caracteres no lo pierda.
--     El recorrido (sic_events.note) sigue completo.

create or replace function public.compras_edit_sic_items(p_sic_id uuid, p_items jsonb, p_note text)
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
  v_desc text;
  v_specs text;
  v_changes text;
  v_text text := '';
  v_count int := 0;
  v_names text[] := '{}';
  v_note text;
  v_old_desc text;
  v_old_specs text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_role := effective_role();
  if v_role is null or v_role not in ('compras', 'admin') then
    raise exception 'Solo Compras puede corregir los artículos';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'Indicá por qué se corrigen los artículos';
  end if;

  select * into v_sic from sics where id = p_sic_id for update;
  if v_sic is null then raise exception 'SIC no encontrada'; end if;
  if v_sic.status not in ('enviada', 'cotizando')
     or exists (select 1 from sic_orders where sic_id = p_sic_id and status <> 'anulada') then
    raise exception 'Los artículos se corrigen antes de adjudicar: si ya se adjudicó, primero rehacé la adjudicación';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Indicá al menos un artículo a corregir';
  end if;
  if (select count(distinct e->>'id') from jsonb_array_elements(p_items) e) <> jsonb_array_length(p_items) then
    raise exception 'Hay un artículo repetido';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_row from sic_items
    where id = nullif(v_item->>'id', '')::uuid and sic_id = p_sic_id
      and review_status = 'activo' and order_id is null
    for update;
    if v_row is null then raise exception 'Artículo no encontrado en esta SIC'; end if;

    v_qty := nullif(v_item->>'quantity', '')::numeric;
    v_desc := regexp_replace(btrim(coalesce(v_item->>'description', '')), '\s+', ' ', 'g');
    v_specs := nullif(btrim(coalesce(v_item->>'specs', '')), '');
    if v_qty is null or v_qty <= 0 then
      raise exception 'Cantidad inválida en "%"', v_row.description;
    end if;
    if v_desc = '' then
      raise exception 'La descripción no puede quedar vacía';
    end if;

    -- Lo guardado se compara normalizado: espacios de más o especificaciones '' no son un cambio.
    v_old_desc := regexp_replace(btrim(v_row.description), '\s+', ' ', 'g');
    v_old_specs := nullif(btrim(coalesce(v_row.specs, '')), '');

    v_changes := '';
    if v_qty <> v_row.quantity then
      v_changes := 'cantidad ' || v_row.quantity::text || ' → ' || v_qty::text;
    end if;
    if v_desc is distinct from v_old_desc then
      v_changes := v_changes || case when v_changes <> '' then ', ' else '' end
        || 'descripción «' || v_desc || '»';
      v_names := v_names || v_desc;
    end if;
    if v_specs is distinct from v_old_specs then
      v_changes := v_changes || case when v_changes <> '' then ', ' else '' end
        || case when v_specs is null then 'sin especificaciones' else 'especificaciones «' || v_specs || '»' end;
    end if;
    if v_changes = '' then continue; end if;

    update sic_items set quantity = v_qty, description = v_desc, specs = v_specs where id = v_row.id;
    v_count := v_count + 1;
    v_text := v_text || case when v_count > 1 then '; ' else '' end || v_old_desc || ': ' || v_changes;
  end loop;

  if v_count = 0 then raise exception 'No hay cambios en los artículos'; end if;

  if array_length(v_names, 1) > 0 then
    perform catalog_register(v_names, false);
  end if;

  v_note := 'Artículos corregidos por Compras — ' || v_text || '. ' || btrim(p_note);

  insert into sic_events (sic_id, actor_id, from_status, to_status, note, kind)
  values (p_sic_id, v_uid, v_sic.status, v_sic.status, v_note, 'edicion');

  -- Aviso al emisor y al jefe de área por el chat de la SIC (el autor lo da por leído).
  -- El motivo va primero: si el detalle es largo, el corte a 2000 caracteres no se lo come.
  insert into sic_messages (sic_id, author_id, body)
  values (p_sic_id, v_uid, left('Artículos corregidos por Compras: ' || btrim(p_note) || '. ' || v_text, 2000));
  insert into sic_message_reads (profile_id, sic_id, last_read_at) values (v_uid, p_sic_id, now())
  on conflict (profile_id, sic_id) do update set last_read_at = excluded.last_read_at;

  select * into v_sic from sics where id = p_sic_id;
  return v_sic;
end;
$function$;

revoke all on function public.compras_edit_sic_items(uuid, jsonb, text) from public, anon;
grant execute on function public.compras_edit_sic_items(uuid, jsonb, text) to authenticated;
