-- "Rehacer adjudicación" (revert_sic_to_normal) no se permite si ya se registró un faltante del proveedor:
-- las OC anuladas por el faltante dejan sus artículos atados a ellas (award_sic no podría reasignarlos)
-- y las cantidades canceladas y el monto aprobado quedarían de la adjudicación anterior.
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
  if exists (select 1 from sic_orders where sic_id = p_sic_id and status = 'anulada')
     or exists (select 1 from sic_items where sic_id = p_sic_id and cancelled_quantity > 0) then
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
$$;
