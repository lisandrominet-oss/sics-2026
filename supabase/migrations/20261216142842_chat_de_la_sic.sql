-- Consultas de la SIC: un chat por SIC para que el emisor, el jefe, Compras y el resto que la ve
-- consulten ahí mismo y la conversación quede registrada.
-- Reglas (decididas con Lisandro, 2026-12-16):
--   * Leen y escriben todos los que pueden abrir la SIC (misma regla que el recorrido, sic_events).
--   * Solo texto, hasta 2000 caracteres, sin editar ni borrar: es un registro.
--   * Con la SIC terminada (cerrada, anulada o rechazada) queda solo lectura.
--   * Aviso en la campana para los involucrados: emisor, jefe del área de la planta, Compras y quien ya escribió.
--   * En vivo por Supabase Realtime (respeta la política SELECT).
-- Aditiva: no cambia get_pending_notifications (la campana desplegada sigue igual hasta el deploy).

-- ---------------------------------------------------------------- quién puede abrir una SIC
-- Las mismas cuatro reglas que las políticas SELECT de sics/sic_events, en una función para reusarlas.
create or replace function public.can_read_sic(p_sic_id uuid)
 returns boolean
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role user_role;
  v_sic record;
begin
  if auth.uid() is null then return false; end if;
  select requester_id, plant_id, status, is_service into v_sic from sics where id = p_sic_id;
  if not found then return false; end if;
  v_role := my_role();
  if v_role in ('admin', 'compras', 'gerencia') then return true; end if;
  if v_sic.requester_id = auth.uid() then return true; end if;
  if has_module('ver-todas-sic') then return true; end if;
  if is_area_member_of_plant(v_sic.plant_id) then return true; end if;
  return v_role = 'panol'
    and not v_sic.is_service
    and v_sic.status in ('orden_emitida', 'recibida', 'cerrada');
end;
$function$;

-- ---------------------------------------------------------------- mensajes
create table public.sic_messages (
  id uuid primary key default gen_random_uuid(),
  sic_id uuid not null references public.sics(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index sic_messages_sic_created_idx on public.sic_messages (sic_id, created_at);
create index sic_messages_author_idx on public.sic_messages (author_id);

alter table public.sic_messages enable row level security;
-- Solo lectura directa; se escribe por post_sic_message.
create policy sic_messages_select on public.sic_messages for select to authenticated
  using (can_read_sic(sic_id));
revoke all on public.sic_messages from anon;
revoke insert, update, delete on public.sic_messages from authenticated;

-- Hasta cuándo leyó cada uno los mensajes de cada SIC.
create table public.sic_message_reads (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  sic_id uuid not null references public.sics(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (profile_id, sic_id)
);
alter table public.sic_message_reads enable row level security;
create policy sic_message_reads_own on public.sic_message_reads for select to authenticated
  using (profile_id = auth.uid());
revoke all on public.sic_message_reads from anon;
revoke insert, update, delete on public.sic_message_reads from authenticated;

-- ---------------------------------------------------------------- leer (con el nombre del autor)
-- El nombre va por acá porque el operativo no puede leer los perfiles de Compras.
create or replace function public.get_sic_messages(p_sic_id uuid)
 returns table(id uuid, author_id uuid, author_name text, body text, created_at timestamptz)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not can_read_sic(p_sic_id) then return; end if;
  return query
    select m.id, m.author_id, coalesce(p.full_name, p.email)::text, m.body, m.created_at
    from sic_messages m
    join profiles p on p.id = m.author_id
    where m.sic_id = p_sic_id
    order by m.created_at, m.id;
end;
$function$;

-- ---------------------------------------------------------------- escribir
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

  insert into sic_message_reads (profile_id, sic_id, last_read_at) values (auth.uid(), p_sic_id, now())
  on conflict (profile_id, sic_id) do update set last_read_at = excluded.last_read_at;
  return v_id;
end;
$function$;

-- ---------------------------------------------------------------- marcar leído
create or replace function public.mark_sic_messages_read(p_sic_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not can_read_sic(p_sic_id) then return; end if;
  insert into sic_message_reads (profile_id, sic_id, last_read_at) values (auth.uid(), p_sic_id, now())
  on conflict (profile_id, sic_id) do update set last_read_at = excluded.last_read_at;
end;
$function$;

-- ---------------------------------------------------------------- campana: SIC con mensajes nuevos
-- Involucrados: emisor, jefe del área de la planta, Compras y quien ya escribió en esa SIC.
-- Rol efectivo (como get_pending_notifications), así "Ver como" muestra lo que vería ese rol.
create or replace function public.get_message_notifications(p_limit integer default 20)
 returns table(id uuid, code text, subject text, status sic_status, last_message_at timestamptz)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_plant uuid;
begin
  if v_uid is null then return; end if;
  v_role := effective_role();
  if v_role is null then return; end if;
  select p.plant_id into v_plant from profiles p where p.id = v_uid;

  return query
    select s.id, s.code, s.subject, s.status, x.last_at
    from (
      select m.sic_id, max(m.created_at) as last_at
      from sic_messages m
      left join sic_message_reads r on r.sic_id = m.sic_id and r.profile_id = v_uid
      where m.author_id <> v_uid
        and (r.last_read_at is null or m.created_at > r.last_read_at)
      group by m.sic_id
    ) x
    join sics s on s.id = x.sic_id
    where (
        s.requester_id = v_uid
        or v_role = 'compras'
        or (v_role = 'area' and v_plant is not null and s.plant_id = v_plant)
        or exists (select 1 from sic_messages mine where mine.sic_id = s.id and mine.author_id = v_uid)
      )
      and can_read_sic(s.id)
    order by x.last_at desc
    limit p_limit;
end;
$function$;

-- Solo usuarios con sesión (por defecto Postgres da EXECUTE a PUBLIC).
revoke execute on function public.can_read_sic(uuid) from public, anon;
revoke execute on function public.get_sic_messages(uuid) from public, anon;
revoke execute on function public.post_sic_message(uuid, text) from public, anon;
revoke execute on function public.mark_sic_messages_read(uuid) from public, anon;
revoke execute on function public.get_message_notifications(integer) from public, anon;
grant execute on function public.can_read_sic(uuid) to authenticated;
grant execute on function public.get_sic_messages(uuid) to authenticated;
grant execute on function public.post_sic_message(uuid, text) to authenticated;
grant execute on function public.mark_sic_messages_read(uuid) to authenticated;
grant execute on function public.get_message_notifications(integer) to authenticated;

-- ---------------------------------------------------------------- en vivo
alter publication supabase_realtime add table public.sic_messages;
