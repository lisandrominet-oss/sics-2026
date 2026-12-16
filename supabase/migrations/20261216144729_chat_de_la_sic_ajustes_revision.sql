-- Ajustes de la revisión del chat de la SIC (20261216142842_chat_de_la_sic):
--   * post_sic_message ya no marca leído al autor: sus propios mensajes nunca le avisan, y marcarlo podía
--     dar por leído un mensaje ajeno que no llegó a ver.
--   * get_sic_messages no expone el correo del autor cuando falta el nombre (lo leen todos los que ven la SIC).

create or replace function public.post_sic_message(p_sic_id uuid, p_body text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_status sic_status;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not can_read_sic(p_sic_id) then raise exception 'No tenés acceso a esta SIC'; end if;
  select status into v_status from sics where id = p_sic_id;
  if v_status in ('cerrada', 'anulada', 'rechazada_jefe', 'rechazada_compras', 'rechazada_gerencia') then
    raise exception 'La SIC terminó: la conversación queda solo como registro';
  end if;
  if length(v_body) = 0 then raise exception 'El mensaje está vacío'; end if;
  if length(v_body) > 2000 then raise exception 'El mensaje supera los 2000 caracteres'; end if;

  -- No toca sics.updated_at: si no, reactivaría los avisos de estado de la campana.
  insert into sic_messages (sic_id, author_id, body) values (p_sic_id, auth.uid(), v_body)
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.get_sic_messages(p_sic_id uuid)
 returns table(id uuid, author_id uuid, author_name text, body text, created_at timestamptz)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not can_read_sic(p_sic_id) then return; end if;
  return query
    select m.id, m.author_id, coalesce(nullif(btrim(p.full_name), ''), 'Usuario')::text, m.body, m.created_at
    from sic_messages m
    join profiles p on p.id = m.author_id
    where m.sic_id = p_sic_id
    order by m.created_at, m.id;
end;
$function$;
