-- can_read_sic_finance devolvía NULL (no false) cuando la SIC no tiene firma pendiente de OC.
-- En RLS da lo mismo, pero se deja explícito.
create or replace function public.can_read_sic_finance(p_sic_id uuid) returns boolean language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_sic record;
begin
  if auth.uid() is null then return false; end if;
  if my_role() in ('admin', 'compras', 'gerencia') then return true; end if;
  if has_module('ver-todas-sic') then return true; end if;
  select requester_id, plant_id, status, pending_order_step into v_sic from sics where id = p_sic_id;
  if not found then return false; end if;
  if is_jefe_of_plant(v_sic.plant_id) then return true; end if;
  return coalesce(v_sic.requester_id = auth.uid()
     and (v_sic.status = 'pendiente_validacion_tecnica'
          or (v_sic.status = 'orden_emitida' and v_sic.pending_order_step = 'validacion')), false);
end;
$function$;
