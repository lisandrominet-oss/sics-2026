# Auditoría SICS · Fase 1: seguridad de base de datos, autenticación y autorización

Fecha: 2026-12-03 · Proyecto Supabase `compras-ser-ind` (producción) · Rama `main` @ f6c5869.
Método: solo consultas `SELECT` sobre `pg_catalog`, `information_schema`, `auth` (metadatos y conteos, sin tokens ni correos), `storage.buckets` y `pg_policies`, más lectura del código del front. Sin DDL, sin escrituras, sin llamadas a RPC, sin transacciones de prueba.

> **Alcance de la lectura del código SQL.** Para las 151 funciones `SECURITY DEFINER` se revisaron catálogo, permisos, `search_path` y bloque de control de acceso. Se leyó el cuerpo **completo** de 55 funciones donde vive la autorización o el riesgo de IDOR: circuito SIC, helpers de rol y módulo, alta y gestión de usuarios, notificaciones, Storage; de las de Remitos que reciben proyecto o usuario se leyó el tramo de control (primeros 1.400 caracteres). En Contratos, Personal, Roster, Obras y Calidad se leyó la cabecera de control y los parámetros. Esos módulos no tienen alcance por planta o proyecto que validar más allá del módulo, salvo lo que se indica en los hallazgos.

---

## 1. Resumen ejecutivo

| Indicador | Valor |
|---|---|
| Funciones en `public` | 174 (151 `SECURITY DEFINER`, 23 `INVOKER`) |
| Con `search_path` fijo | **174 / 174** (`public, pg_temp`; 2 invoker con solo `public`) |
| Con `EXECUTE` dinámico en el cuerpo actual | **0** |
| DEFINER ejecutables por `anon` | **1** (`register_shortfall`, protegida por `auth.uid()`) |
| DEFINER de negocio sin control de rol o módulo en SQL | **0** |
| DEFINER con hallazgo directo | 17 (3 ALTO o MEDIO, el resto BAJO o de negocio) |
| Tablas con RLS | **67 / 67** (0 vistas, 0 vistas materializadas) |
| Políticas `USING (true)` | 0 (las más abiertas usan `auth.uid() IS NOT NULL` en catálogos no sensibles) |
| Buckets | 5, todos privados; 3 sin límite de tamaño ni lista de MIME |
| Usuarios Auth | 8, todos Google, 0 con contraseña, 0 sin email confirmado |
| Dominios permitidos | 2, ninguno público (gmail, outlook, etc.) |

**Conclusión:** el diseño "todo por RPC `SECURITY DEFINER` con control en SQL" está bien implementado. Toda RPC de negocio valida sesión y rol o módulo dentro de la base y no confía en el front. **No hay hallazgos CRÍTICOS.** Hay **3 ALTOS**:
1. Un usuario **pausado** conserva acceso por API, porque `my_role()` no mira `active`.
2. El bucket `sic-files` permite **borrar adjuntos ajenos** (política amplia más un IDOR por `attach_file`).
3. Los poseedores de los módulos Contratos, Proveedores y Catálogo pueden **escribir directo en las tablas**, salteándose las RPC y su historial.

---

## 2. Matriz de las 151 funciones `SECURITY DEFINER`

| Grupo | Cant. | Control de acceso verificado | Con hallazgo |
|---|---|---|---|
| RPC con `auth.uid() is null` + `effective_role()` / `has_module(...,true)` al inicio (SIC, Contratos, Personal, Obras, Catálogo, staff, notificaciones) | 65 | Sí | `attach_file` (A2), `register_shortfall` (M1), `update_sic_details` (M4), `record_delivery` (B1), `return_contract` / `record_contract_usage` / `record_provider_invoice` / `update_provider_invoice` (B2), `get_pending_notifications` (M5), `staff_update_user` (B9), `staff_set_user_modules` (B7) |
| Calidad, vía `cal_require()` (que valida sesión, módulo y rol) | 11 | Sí | Módulo sin UI en main (ver Fase 0, H4) |
| Remitos, vía `remito_require()`; las que reciben proyecto validan `remito_staff.project_id` | 17 | Sí | — |
| Remitos, predicados de RLS (`remito_can_see_*`) | 2 | Sí | — |
| Roster, vía `roster_require*()` | 29 | Sí, pero solo por módulo | M2 (tarifas y cierres sin permiso propio) |
| Predicados de Obras y archivos (`can_manage_obras`, `can_view_obras`, `obras_access`, `can_read_sic_file_path`) | 4 | Sí | `can_manage_obras` (B8) |
| Helpers sobre la propia identidad, triggers e internos (`my_role`, `effective_role`, `has_module`, `is_*_of_plant`, `my_plant_id`, `sic_node_label`, `check_sic_project_node`, `handle_new_user`, `*_log`, `*_actor_name`, `roster_insert_assignment`, etc.) | 23 | No aplica: devuelven datos del propio `auth.uid()` o no son ejecutables por `authenticated` (14 de 23) | `my_role` (A1); `project_nodes_set_path` y `sics_project_node_guard` ejecutables por `authenticated` (B3) |
| **Total** | **151** | | **17 con hallazgo, 134 sin hallazgo** |

### Respuesta puntual a los criterios a) a e)
- **a) Ejecutables por `anon`:** solo `register_shortfall` entre las DEFINER (por `PUBLIC` y `anon`). Corta con `No autenticado`. Las otras 4 con `PUBLIC` son INVOKER inocuas (`catalog_norm`, `sic_event_kind`, `guard_voided_contract*`). La causa es sistémica: ver M1.
- **b) Sin `auth.uid() IS NOT NULL` al inicio:** las 23 de la última fila, todas helpers o triggers que devuelven `false`/`null` sin sesión o no son invocables; y las 58 de Calidad, Remitos y Roster, donde el chequeo está dentro de `*_require()`. Ninguna RPC de negocio queda abierta sin sesión.
- **c) Confiar en el front:** ninguna. Todas validan rol (`effective_role`) o módulo (`has_module(..., true)`) en SQL, y además el estado de la SIC y la pertenencia (solicitante, jefe de la planta).
- **d) IDOR por parámetro de usuario, rol o planta:**
  - `create_sic` ignora `p_plant_id` salvo para Compras y admin.
  - `jefe_review_sic`, `technical_review` y `review_sic_items` contrastan la planta del perfil.
  - `staff_*` impiden que Gerencia toque o asigne `admin` y que se cambie a sí misma.
  - `remito_*` y `cal_set_staff` son solo para el admin del módulo.

  El único IDOR encontrado es por **ruta de archivo** (`attach_file.p_storage_path`, A2).
- **e) `search_path` e inyección:** 174/174 con `search_path` fijo, 0 `EXECUTE` dinámico vivo. Las reescrituras con `pg_get_functiondef` + `execute` existen solo dentro de migraciones ya aplicadas (Fase 0).

---

## 3. Login con Google, alta de usuarios, `has_module` y "Ver como"

**Trigger:** `auth.users.on_auth_user_created → handle_new_user()` (DEFINER, solo `service_role` puede ejecutarla).
1. Toma el dominio del email y lo compara con `app_settings.allowed_email_domains` (2 dominios, ninguno público). **Si no coincide, lanza excepción y el alta en Auth falla:** una cuenta personal de Google ajena no llega a tener usuario.
2. Si el email está en `user_provisioning` (hoy 38 pendientes, ninguno admin), crea el perfil con ese rol, área y planta, y borra la fila.
3. Si no está, crea el perfil **con `role = null`** (solo el primer perfil de la base recibe `admin`; hoy hay 8). Con rol nulo, `effective_role()` y `has_module()` devuelven nulo o falso: ninguna RPC de negocio lo deja pasar y el middleware lo manda a `/pendiente`. Por API sí puede leer `plants`, `projects`, `project_nodes` e `item_catalog` (B5).

**Riesgo no verificable por SQL (M6):** si el proveedor *Email* de Supabase Auth está habilitado sin confirmación obligatoria, alguien podría registrarse con un email del dominio permitido que esté en `user_provisioning` y heredar ese rol. Hoy los 8 usuarios son Google, sin contraseña y con email confirmado, pero la configuración del proveedor se ve en el dashboard (Fase 4).

**`has_module(p_module, p_effective)`:**
- Exige un perfil `active` con rol.
- Admin: todos los módulos. Con `p_effective` y "Ver como" activo, usa los defaults del rol simulado.
- Resto: override booleano en `profiles.module_overrides`; si no hay override, `module_default(role, módulo)`.

Los overrides solo los escribe `staff_set_user_modules`, que exige Gerencia o admin, valida las claves, impide tocar admins y no permite que Gerencia cambie los suyos. Correcto.

**"Ver como":** no es solo visual. `components/RoleSwitcher.tsx` hace `UPDATE profiles SET acting_as_role` directo, permitido solo por `profiles_admin_write` (`my_role() = 'admin'`); no existe política de UPDATE para otros roles. El valor **queda guardado en la base** (hoy 1 perfil lo tiene puesto) y vale en todos los dispositivos.
- `effective_role()` lo aplica solo si el rol real es `admin`: **un no-admin no puede simular otro rol**.
- Inconsistencia (B6): las **RPC** usan el rol simulado, pero la **RLS** usa el real (`my_role()`, `has_module(...)` con `p_effective = false`). El admin "viendo como operativo" sigue leyendo todo lo de un admin, así que la simulación no reproduce lo que vería ese rol.

---

## 4. RLS y vistas

- **RLS activa en las 67 tablas.** No hay vistas, así que no aplica `security_invoker`.
- **Lectura de SIC por rol:**

  | Rol | Qué lee |
  |---|---|
  | Staff (admin, Compras, Gerencia) | Todo |
  | Solicitante | Lo propio |
  | Área / operativo | Su planta (`is_area_member_of_plant`, exige `active`) |
  | Pañol | Bienes en `orden_emitida`, `recibida` y `cerrada` de **todas las plantas** (M5) |
  | Módulo `ver-todas-sic` | Todo |

  Montos solo por `sic_finance` / `can_read_sic_finance`. Ver Fase 0 H2: la columna vieja `sics.final_amount` todavía se expone.
- **Escrituras:** `sics`, `sic_items`, `sic_events`, `sic_files`, `sic_finance`, `profiles`, `plants`, `projects`, `app_settings` y `user_provisioning` solo se escriben por política `*_admin_write` (`my_role() = 'admin'`). El resto va por RPC. **Excepción:** las tablas de Contratos, Proveedores, Facturas de proveedor y Catálogo tienen políticas `ALL` por módulo (A3).
- **Datos sensibles:**
  - `employees` y `employee_events`: SELECT por módulo `personal`.
  - `roster_*`: SELECT por módulo `roster`, incluidas las tarifas `roster_rates` (M2).
  - Contratos en USD: por módulo `contratos`.
  - `providers`: por `proveedores`, `contratos`, o rol Compras o admin.

  No hay ninguna lectura abierta a todo `authenticated` sobre estas tablas.
- **`WITH CHECK`:** todas las políticas `ALL` lo tienen, igual a su `USING`.

---

## 5. Storage y notificaciones

| Bucket | Público | Límite | MIME |
|---|---|---|---|
| `sic-files` | no | **sin límite** | **cualquiera** |
| `contract-files` | no | **sin límite** | **cualquiera** |
| `provider-files` | no | **sin límite** | **cualquiera** |
| `remito-files` | no | 10 MB | jpeg, png, webp, pdf |
| `avatars` | no | 5 MB | jpeg, png, webp |

**Políticas sobre `storage.objects`:**
- `sic-files`:
  - SELECT con `can_read_sic_file_path(name)`, que reproduce la lectura por tipo de archivo y estado. Correcto.
  - INSERT para admin, Compras y Pañol en cualquier ruta; área y operativo solo `referencia` de SIC propias. No hay UPDATE, así que no se puede sobrescribir.
  - DELETE: ver A2.
- `contract-files` / `provider-files`: `ALL` por módulo.
- `remito-files`: lectura según la RLS del despacho; alta y baja para admin o Logística; baja solo en borrador.
- `avatars`: solo la carpeta propia.

Hoy los 39 adjuntos SIC están consistentes: ninguna ruta fuera de su SIC, ninguna fila sin objeto ni objeto sin fila.

**Notificaciones:**
- `get_pending_notifications(p_limit)` usa `auth.uid()` y `effective_role()` y nunca recibe usuario por parámetro. Filtra por rol, por planta (jefe) o por solicitante (área y operativo). No permite ver avisos de otros usuarios.
- `notification_reads` tiene una sola política `ALL` con `profile_id = auth.uid()` en `USING` y `WITH CHECK`, así que no se pueden leer ni marcar las lecturas de otro.
- Pañol recibe los avisos de todas las plantas (M5).

---

## 6. Hallazgos detallados

### ALTO

**A1 · `public.my_role()` no filtra perfiles inactivos: un usuario pausado conserva acceso por API**
- *Evidencia:* `my_role()` = `select role from profiles where id = auth.uid()` (sin `and active`). `effective_role`, `has_module`, `is_area_member_of_plant` e `is_jefe_of_plant` **sí** filtran `active`.
- *Fallo:* pausar a alguien (`staff_update_user(..., p_active=false)`) es el mecanismo de baja. El middleware lo manda a `/pendiente`, pero su sesión de Supabase sigue siendo válida y la RLS usa `my_role()` en:
  - `sics_select_staff`, `sic_items_select`, `sic_events_select`, `profiles_select_staff`, `app_settings_select_staff`, `providers_select_sic_circuit`;
  - `can_read_sic_file`, `can_read_sic_finance`, y las políticas de Storage `sic_files_storage_insert/delete`;
  - todas las `*_admin_write`.

  Un Compras o Gerencia pausado sigue leyendo todas las SIC, montos y adjuntos. Un Pañol o Compras pausado puede subir y borrar objetos de `sic-files`. Un admin pausado conserva escritura total.
- *Exposición hoy:* 0 perfiles inactivos. Es latente, y se activa en la primera baja.
- *Remediación:*
  ```sql
  create or replace function public.my_role() returns user_role
  language sql stable security definer set search_path = public, pg_temp as $$
    select role from profiles where id = auth.uid() and active
  $$;
  ```
  Además, al pausar, cerrar las sesiones del usuario desde el servidor (Auth Admin `signOut` del usuario o borrado de sus refresh tokens con service role).

**A2 · Borrado de adjuntos ajenos en `sic-files` (política DELETE amplia más IDOR en `public.attach_file`)**
- *Evidencia:*
  - La política `sic_files_storage_delete` permite DELETE si `my_role()` es admin, **Compras o Pañol (cualquier objeto del bucket)**, o si existe una fila de `sic_files` con `storage_path = name` y `uploaded_by = auth.uid()`.
  - `attach_file` no valida `p_storage_path`: ni que empiece por `p_sic_id/p_file_type/` ni que el objeto exista o sea del usuario. Para `referencia` solo exige ser el solicitante de esa SIC.
  - El front (`components/SicActions.tsx:184`) borra el objeto de Storage **antes** de llamar a `delete_sic_file`.
- *Fallo:*
  - Pañol o Compras pueden borrar cualquier cotización, OC, factura o remito, de cualquier planta y en cualquier estado.
  - Un solicitante (área u operativo) puede registrar en su propia SIC una fila `referencia` que apunte a la ruta de un archivo ajeno que pueda ver (remitos o certificados de su planta), quedar como `uploaded_by` y habilitarse el DELETE de ese objeto.
  - Como el front borra primero, aun cuando la RPC rechaza (estado incorrecto) el archivo ya se perdió y queda una fila huérfana.

  En conjunto, permite destruir documentación de respaldo de compras.
- *Remediación:*
  ```sql
  -- 1) attach_file: exigir ruta dentro de la SIC y del tipo, y objeto subido por quien registra
  if p_storage_path not like p_sic_id::text || '/' || p_file_type::text || '/%'
     or not exists (select 1 from storage.objects o
                    where o.bucket_id = 'sic-files' and o.name = p_storage_path
                      and o.owner_id = auth.uid()::text) then
    raise exception 'Ruta de archivo inválida';
  end if;
  -- 2) DELETE en storage: solo el dueño del objeto y solo si ya no hay fila que lo referencie
  drop policy sic_files_storage_delete on storage.objects;
  create policy sic_files_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'sic-files' and owner_id = auth.uid()::text
         and not exists (select 1 from public.sic_files f where f.storage_path = objects.name));
  ```
  En el front, llamar primero a `delete_sic_file` y recién después a `storage.remove` (o hacer el borrado del objeto en servidor con service role).

**A3 · Escritura directa en tablas por módulo: se salta las RPC y su historial**
- *Evidencia:* políticas `ALL` con `has_module(...)` en `USING` y `WITH CHECK`:
  - `contracts`, `contract_items`, `contract_item_rates`, `contract_installments`, `contract_usage`, `contract_documents`, `contract_events`, `contract_alerts`, `provider_invoices`, `provider_invoice_lines` (módulo `contratos`);
  - `providers`, `provider_categories`, `provider_category_links`, `provider_comments`, `provider_files` (`proveedores`);
  - `item_catalog` (`catalogo`).

  Por defecto estos módulos los tienen Compras y admin, más 1 override.
- *Fallo:* contradice la regla del proyecto ("el front solo llama RPCs; solo admin escribe directo"). Con su sesión, un usuario de Compras puede, por PostgREST:
  - cambiar el estado de una cuota a `pagada`;
  - editar importes en USD o el tipo de cambio de una factura;
  - **borrar filas de `contract_events`** (el historial);

  todo sin pasar por las validaciones de `record_provider_invoice`, `accept_installment_difference`, `void_contract`, etc. Los triggers `guard_voided_contract*` solo protegen contratos anulados.
- *Remediación:* dejar en esas tablas solo políticas `FOR SELECT` por módulo, y que toda escritura pase por las RPC DEFINER, que ya existen y ya validan el módulo:
  ```sql
  drop policy contract_events_staff_all on public.contract_events;
  create policy contract_events_select on public.contract_events for select to authenticated
    using ((select has_module('contratos')));
  -- repetir el patrón en cada tabla listada; para escrituras que hoy hace el front directo,
  -- crear la RPC que falte antes de quitar la política (verificar en Fase 3 qué escribe el front).
  ```

### MEDIO

**M1 · Privilegios por defecto dan `EXECUTE` a `anon`, y `public.register_shortfall` quedó abierta**
- `pg_default_acl` del esquema `public` otorga `EXECUTE` a `anon` y `authenticated` en toda función nueva. Las migraciones lo corrigen función por función, y `register_shortfall` (DEFINER, faltante del proveedor) quedó con `PUBLIC` y `anon`. Hoy la protege `auth.uid() is null`. El riesgo es la próxima función que se olvide.
- *Remediación:*
  ```sql
  revoke execute on function public.register_shortfall(uuid, jsonb, numeric, boolean, text) from public, anon;
  alter default privileges for role postgres in schema public revoke execute on functions from public, anon;
  ```

**M2 · Roster: `roster_require_rates()` y `roster_require_write()` son alias de `roster_require()`**
- Quien tiene el módulo `roster` (admin y Gerencia por defecto) ve y edita **tarifas por hora** (`roster_rates_list`, `roster_save_rate`, `roster_delete_rate`, `roster_cost_summary`) y puede **cerrar y reabrir períodos**. También lee `roster_rates` directo por RLS. Los helpers existen pero no separan nada.
- *Remediación:* si las tarifas deben ser más restringidas, crear el módulo `roster-tarifas` (sumarlo a `module_default` y a `staff_set_user_modules`) y usar `has_module('roster-tarifas', true)` en `roster_require_rates()`, más una política SELECT aparte en `roster_rates`. **Decisión de negocio.**

**M3 · Calidad activo en producción sin UI** (detalle en Fase 0, H4): 12 RPCs de escritura habilitadas para admin y Gerencia.

**M4 · `public.update_sic_details`: el solicitante edita después de que el jefe aprobó**
- En `enviada`, ya aprobada por el jefe pero antes de que Compras la tome, el solicitante puede cambiar artículos y cantidades sin volver a aprobación. Deja el evento «Editada por el solicitante». Es lo que pedía la migración `editar_sic_antes_de_compras`, pero debilita el control del jefe.
- *Opción:* si viene de `operativo`, volver a `pendiente_aprobacion_jefe` cuando cambien artículos o cantidades. **Decisión de negocio.**

**M5 · Pañol ve y recibe avisos de SIC de todas las plantas**
- `sics_select_panol`, `sic_items_select_panol`, `sic_events_select_panol` y la rama `panol` de `get_pending_notifications` no filtran por `plant_id`. Con Fase 0 H2 abierta, esto incluye `sics.final_amount` y las notas con monto.
- *Opción:* agregar `and plant_id = my_plant_id()` si el pañol es por planta. **Decisión de negocio** (puede ser un pañol central).

**M6 · Alta por email sin verificar (no verificable por SQL)**
- `handle_new_user` asigna el rol pre-cargado solo por coincidencia de email. Hay que confirmar en Supabase Auth que el proveedor *Email* esté deshabilitado o con confirmación obligatoria, y que solo Google esté activo. Queda para la Fase 4.

### BAJO

| # | Objeto | Hallazgo | Remediación |
|---|---|---|---|
| B1 | `record_delivery` | Acepta `quantity_received` negativo, así que puede bajar lo ya recibido | `if (v_item->>'quantity_received')::numeric < 0 then raise exception ...` |
| B2 | `return_contract`, `record_contract_usage`, `record_provider_invoice`, `update_provider_invoice` | Guardan rutas de Storage sin validar prefijo ni existencia (el bucket ya es solo del módulo) | Validar contra `storage.objects` como hace `remito_attach_file` |
| B3 | `project_nodes_set_path`, `sics_project_node_guard`, `guard_voided_contract*` y TRUNCATE en 67 tablas | Funciones trigger con `EXECUTE` para `authenticated`; `TRUNCATE` concedido a `anon` y `authenticated` (no alcanzable por PostgREST, pero no lo frena la RLS) | `revoke execute ... from authenticated, anon`; `revoke truncate on all tables in schema public from anon, authenticated` |
| B4 | Buckets `sic-files`, `contract-files`, `provider-files` | Sin límite de tamaño ni lista de MIME | `update storage.buckets set file_size_limit = ..., allowed_mime_types = '{application/pdf,image/*,...}'` (en migración) |
| B5 | `plants`, `projects`, `project_nodes`, `item_catalog` | Legibles por cualquier usuario autenticado, incluido uno sin rol | Cambiar a `my_role() is not null` o `effective_role() is not null` |
| B6 | "Ver como" | RLS con rol real y RPC con rol simulado: la simulación no es fiel y el valor queda persistido | Documentar, o limpiar `acting_as_role` al cerrar sesión |
| B7 | `staff_set_user_modules` | No acepta la clave `remitos`, pero `remito_set_staff` la exige: hoy solo un admin (por UPDATE directo) puede habilitar Remitos | Agregar `remitos` a `v_valid` (funcional) |
| B8 | `can_manage_obras` | Cualquier área u operativo de una planta de Ingeniería (hoy 1) puede editar o borrar el plan de **cualquier** proyecto | Confirmar si debe acotarse por proyecto |
| B9 | `staff_update_user` | Gerencia puede cambiar el rol o pausar a otro usuario de Gerencia | Confirmar regla; si no, bloquear `v_old.role = 'gerencia'` para no-admin |
| B10 | `profiles_select_staff` | Pañol ve todos los perfiles (email, rol, módulos) | Quitar `panol` o restringir columnas por vista o RPC |

---

## 7. Prioridad sugerida (sin ejecutar)
1. **A1** (una línea en `my_role`) y **M1** (revocar y default privileges): de bajo riesgo y alto valor.
2. **A2**: validar ruta en `attach_file`, política DELETE por dueño e invertir el orden en el front.
3. **A3**: pasar a SELECT-only, después de inventariar en la Fase 3 qué escribe el front directo sobre esas tablas.
4. Decisiones de negocio: M2, M4, M5, B8, B9.
5. Fase 4: confirmar la configuración de Auth (M6) y cerrar sesiones al pausar.

Cada cambio de RPC o política se tiene que probar en transacción reversible con usuarios simulados antes de aplicarlo (regla del proyecto). Esta fase no ejecutó ninguna prueba de escritura.
