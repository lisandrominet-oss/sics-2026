-- Retrocesos, bloque D: el historial y el estado de la SIC solo cambian por RPC (que deja evento).
-- Admin ya no puede editar ni borrar eventos, ni cambiar estado, montos, artículos, OC o archivos en directo.
-- Verificado: el front no escribe directo en estas tablas (todo pasa por RPC SECURITY DEFINER).
drop policy if exists sic_events_admin_write on public.sic_events;
drop policy if exists sics_admin_write on public.sics;
drop policy if exists sic_items_admin_write on public.sic_items;
drop policy if exists sic_orders_admin_write on public.sic_orders;
drop policy if exists sic_finance_admin_write on public.sic_finance;
drop policy if exists sic_order_finance_admin_write on public.sic_order_finance;
drop policy if exists sic_files_admin_write on public.sic_files;
