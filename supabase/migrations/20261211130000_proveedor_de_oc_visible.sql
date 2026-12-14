-- Nombre del proveedor de cada OC de una SIC (decisión de Lisandro, 2026-12-11).
-- Lo ven Compras, admin, Gerencia, el jefe del área de la SIC y Pañol (cuando ya puede ver la SIC).
-- El operativo no ve proveedores. La tabla providers sigue cerrada: esto devuelve solo el nombre de los de esa SIC.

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
    where o.sic_id = p_sic_id;
end;
$$;
revoke all on function public.sic_order_providers(uuid) from public, anon;
grant execute on function public.sic_order_providers(uuid) to authenticated;
