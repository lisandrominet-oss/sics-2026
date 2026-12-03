# Auditoría SICS · Fase 0: migraciones y deriva

Fecha: 2026-12-03 · Proyecto Supabase `compras-ser-ind` (producción) · Rama `main` @ f6c5869.
Método: solo consultas `SELECT` sobre catálogos (`supabase_migrations`, `pg_catalog`, `information_schema`, `storage`) y conteos de solo lectura; sin DDL, sin escrituras, sin llamadas a RPC, sin cambios de código.

## 1. Resumen ejecutivo

| Métrica | Valor |
|---|---|
| Migraciones registradas en la base | **80** (no 82) |
| Archivos en `supabase/migrations/` (main) | **52** |
| Versiones (timestamp) iguales entre base y repo | **0 de 52** |
| Nombres que coinciden | 46 |
| En base y sin archivo en main | **34** (22 fundacionales de septiembre, 3 Remitos fase 2, 4 Calidad, 3 renombradas, 2 fusionadas) |
| En repo y sin registro en base con ese nombre | **6** (3 renombradas, `drop_montos_de_sics`, `limpiar_notas_con_monto`, `editar_sic_antes_de_compras`) |
| Archivos emparejados con contenido idéntico al aplicado (sin comentarios ni espacios) | **46 de 49**; 3 difieren poco |
| Funciones en `public` (sin extensiones) | 174, 151 `SECURITY DEFINER` |
| Tablas en `public` | 67 (todas con RLS); 0 vistas, 0 vistas materializadas (corregido en Fase 1: decía 64) |
| Buckets de Storage | 5 (todos privados) |

**En una frase:** la base de producción **no se puede reconstruir desde main**: falta todo el esquema fundacional y dos módulos enteros (Calidad y Remitos fase 2) viven en la base pero solo en ramas sin mergear. Además, el cierre de la fuga de montos sigue **sin aplicar**: `sics.final_amount` existe y tiene datos.

## 2. Tabla comparativa Base vs. Git

### 2.1 En la base, sin archivo en main (34)

| Grupo | Migraciones (versión en base) | Dónde está el SQL hoy |
|---|---|---|
| Fundacional, sep-2026 (22) | `initial_schema` 20260913162917, `rls_policies`, `rpc_functions`, `auth_trigger`, `storage_setup`, `fix_null_role_checks_and_grants`, `admin_role_impersonation`, `add_enum_values_for_items_feature`, `projects_and_sic_items`, `rpc_functions_items_and_observacion`, `delete_files_and_partial_receipt`, `restrict_close_sic_to_compras`, `user_provisioning_and_auto_assign`, `seed_ser_ind_provisioning`, `add_anulada_status`, `cancel_sic_function`, `notification_reads`, `handle_new_user_consume_provisioning`, `create_providers_module`, `add_quality_cert_column_and_enum`, `quality_cert_functions_and_tracking`, `restrict_pending_certs_function_grants` 20260922151156 | Solo en la base. 21 recuperadas **sin commitear** en `~/sics-base-wt` (rama `base-replicable`, archivos `??`); `seed_ser_ind_provisioning` excluida a propósito (carga `user_provisioning`, 43 filas, correos reales) |
| Remitos fase 2 (3) | `remitos_fase2_esquema` 20261106152003, `remitos_fase2_funciones` 20261106194729, `remitos_fase2_ajustes` 20261106200333 | Rama `modulo-remitos` (también en `origin`), **sin mergear a main**, con otros timestamps (2026110614xxxx/150000) |
| Calidad (4) | `modulo_calidad_esquema` 20261108205618, `calidad_funciones` 20261108210017, `calidad_enganche` 20261108210102, `calidad_ajustes_revision` 20261109134259 | Rama `modulo-calidad` (también en `origin`), **sin mergear a main** |
| Renombradas, contenido idéntico (3) | `allow_new_contract_event_types` ↔ repo `contract_events_new_event_types`; `fix_void_invoice_jsonb_null` ↔ `fix_void_invoice_null_jsonb`; `fix_void_invoice_case_literals_cast` ↔ `fix_void_invoice_all_literal_case_cast` | En main con otro nombre y timestamp (hash idéntico) |
| Fusionadas en otro archivo (2) | `drop_old_create_sic_overload` (está al final de `20260930130000_sic_plant_lock_and_on_behalf_of.sql`); `item_level_review_wording` (no tiene archivo; `20261006100000_item_level_review.sql` difiere en 47 caracteres del aplicado, **no verificado** si incluye este ajuste) | Main |

### 2.2 En el repo, sin registro en la base con ese nombre (6)
- 3 renombradas (arriba): aplicadas.
- `20261012100100_drop_montos_de_sics.sql`: **NO aplicada** (ver §3).
- `20261012100200_limpiar_notas_con_monto.sql`: **NO aplicada** (ver §3).
- `20261019120000_editar_sic_antes_de_compras.sql`: **aplicada fuera del registro**. Evidencia: hay 2 eventos «Editada por el solicitante» desde 2026-10-19 15:52 UTC (texto que solo produce esa versión de `update_sic_details`), pero ninguna migración registrada lo contiene hasta `modulo_obras` (20261124180955), que volvió a declarar la función. Hoy `update_sic_details` tiene 1 sola firma y permite editar en `en_observacion`, `pendiente_aprobacion_jefe` y `enviada`, es decir, el comportamiento de esa migración.

### 2.3 Diferencias de contenido en pares con el mismo nombre (sin comentarios ni espacios)
| Archivo | Diferencia | Explicación |
|---|---|---|
| `sic_plant_lock_and_on_behalf_of` | +81 caracteres en el repo | Incluye el `drop function ... create_sic(...6 args)` que en la base es la migración aparte `drop_old_create_sic_overload` |
| `item_level_review` | +47 caracteres en el repo | Sin clasificar |
| `modulo_personal` | +12 caracteres en el repo | Sin clasificar |

16 funciones vivas tienen un cuerpo que no aparece literal en ninguna migración (`create_contract`, `catalog_save`, `review_sic_items`, etc.). Están explicadas: `modulos_por_usuario` e `item_level_review_wording` las reescriben con `pg_get_functiondef` + `replace` + `execute`, así que se reproducen si se reaplica la cadena en orden.

## 3. Estado verificado de los DROP y cambios pendientes en SIC

| Ítem | Estado en producción | Evidencia |
|---|---|---|
| `sics.final_amount` | **Sigue existiendo, con datos** | 3 SIC con valor: SIC-COMP-2026-0001, -0002 y -0003 (todas `cerrada`, bienes). Las 3 tienen fila en `sic_finance` con el mismo monto |
| `sics.estimated_amount` | Sigue existiendo, vacía | 0 filas con valor |
| Precondiciones de `drop_montos_de_sics` | **Se cumplen hoy** | 0 SIC con `final_amount` sin fila en `sic_finance`; 0 con `estimated_amount` |
| Privilegios | `authenticated` (y `anon`) tienen SELECT/INSERT/UPDATE de columna sobre ambas | `information_schema.column_privileges` |
| Quién puede leer esas 3 filas por API (RLS de `sics`) | El solicitante; jefe/operativo de la planta (`sics_select_area`); **Pañol** (`sics_select_panol`: bienes en orden_emitida/recibida/cerrada, o sea las 3); quien tenga el módulo `ver-todas-sic` | `pg_policies` |
| Notas con monto en `sic_events` | **2 notas vivas**, ambas en SIC-COMP-2026-0003: «Monto cargado: N» y «Clasificada como cuenta corriente — proveedor <razón social>». 0 del patrón «compra directa. Monto:» | Conteo por los mismos patrones de `limpiar_notas_con_monto`. Las leen los mismos roles de arriba (políticas de `sic_events`) |
| Notas con números sin clasificar | 3 notas más contienen «monto» o números de 4+ cifras | **No revisadas** una por una (pueden ser cantidades o códigos) |
| RPCs o vistas que lean `sics.final_amount` | **Ninguna** | Ninguna función de `public` referencia `final_amount` fuera de `sic_finance`; no hay vistas |
| Front (main) | No lee `sics.final_amount`: usa `sic_finance` (`app/(app)/inicio/page.tsx`, `dashboard/page.tsx`, `sic/[id]/page.tsx`, `components/SicsList.tsx`). Los `select("*")` sobre `sics` son `head: true` (solo conteo) | grep |
| Tipos | `lib/database.types.ts` todavía declara `sics.final_amount` y `estimated_amount` | Habrá que regenerarlos tras el DROP |
| Deploy de Vercel con el front nuevo | **No verificado** (es de la Fase 4) | — |

## 4. Inventario de objetos huérfanos o inactivos expuestos en producción

### 4.1 Calidad (avance de obra), solo en la rama `modulo-calidad`
- **Tablas (10):** `cal_projects` (1 fila), `cal_groups` (1), `cal_bays` (1), `cal_templates` (4), `cal_stages` (9), `cal_events` (3), `cal_items`, `cal_counts`, `cal_notes`, `cal_staff` (0). Todas con RLS y una política SELECT `has_module('calidad')`.
- **Funciones:** 18 `cal_*`; 12 ejecutables por `authenticated` (`cal_save_project`, `cal_save_item`, `cal_save_counts`, `cal_set_staff`, `cal_add_note`, `cal_delete_note`, etc.). Exigen `cal_role()`, que devuelve `admin` para admin y `consulta` para cualquiera con el módulo.
- **Enganche con código vivo:** `calidad_enganche` reescribió `module_default` (hoy devuelve `calidad` = true para **admin y gerencia**) y `staff_set_user_modules` (acepta `calidad`; la versión posterior de main, `permiso_ver_todas_las_sic`, también la lista).
- **Accesible hoy:** no hay ruta en main (`app/(app)` no tiene `/calidad`; `remitos/calidad` es la inspección de Remitos fase 1, otra cosa). Pero por API un admin o gerencia (hoy 1 activo de cada uno) puede leer las tablas y ejecutar los `cal_save_*`, y Gerencia puede habilitar el módulo a otros usuarios. 0 usuarios con override `calidad`.

### 4.2 Remitos fase 2 (pañolero de proyecto), solo en la rama `modulo-remitos`
- Tablas vivas: `remito_receptions` (1 fila), `remito_site_movements` (1), `remito_staff` (0), `remito_egresses` (0), `remito_egress_lines`.
- Main no tiene las pantallas `remitos/recepcion`, `remitos/en-obra` ni `remitos/usuarios` (commit 5b5780f, no incluido en main) y ningún archivo de main referencia esas tablas.
- **No verificado:** si las migraciones de fase 2 redefinieron funciones de fase 1 que main sí usa (lo que haría que main contra una base nueva se comporte distinto que en producción). Queda para la Fase 1 o 2.

### 4.3 Multiempresa (en pausa)
- **Nada en producción:** no hay tablas, columnas ni esquemas de tenant/organización (las únicas coincidencias son `carrier_company` de Remitos).
- El material vive fuera de git: 21 migraciones fundacionales recuperadas, sin seguimiento (`??`) en `~/sics-base-wt` (rama `base-replicable`).

### 4.4 Otros
- `lib/database.types.ts` no incluye las tablas `cal_*` ni las de Remitos fase 2: los tipos no reflejan la base real.
- Funciones ejecutables por `anon` (5): `register_shortfall` (**SECURITY DEFINER**, pero corta con `auth.uid() is null`), `sic_event_kind`, `catalog_norm`, y las funciones trigger `guard_voided_contract*`. Queda para la Fase 1.
- Buckets: `sic-files` (39 objetos), `contract-files` (15), `remito-files` (3), `avatars` (0), `provider-files` (0). Todos privados. `sic-files` y `provider-files` se crean en migraciones que no están en main.
- `supabase/remitos-limpiar-pruebas.sql`: script manual de borrado, fuera de `migrations/`. No se ejecutó.

## 5. Diagnóstico de reproducibilidad

**Reconstruir `compras-ser-ind` desde main hoy: no se puede.**
1. La primera migración del repo (`20260930120000_contracts_schema`) depende de `profiles` (10 referencias) y `sics`, que nacen en las 22 migraciones fundacionales que no están en git. Falla en el primer archivo.
2. Aunque se agregaran las 21 recuperadas, faltarían Calidad (4) y Remitos fase 2 (3). Una base nueva quedaría con **15 tablas menos** y con otro `module_default` (sin `calidad`).
3. Se aplicarían 2 cambios que producción no tiene: el DROP de las columnas de monto y la limpieza de notas.
4. El orden cambia: los timestamps del repo no coinciden con los de la base (p. ej. `anular_contrato` es 20261019130000 en el repo y 20261020133215 en la base, después de `roster_funciones`).
5. No hay `supabase/config.toml` ni seed versionado (umbral de Gerencia, `allowed_email_domains`, plantas, aprovisionamiento) ni configuración de Auth/Google en el repo.
6. Riesgo latente con la CLI: como 0 de 52 versiones coinciden, un `supabase db push` contra producción vería las 52 como pendientes e intentaría aplicarlas, incluidas las 2 que modifican montos y notas.

**Segunda instancia para otro cliente:** el mismo problema, agravado porque el único SQL fundacional fuera de la base está sin commitear en una carpeta local. Hoy la única fuente completa del esquema es `supabase_migrations.schema_migrations.statements` de producción (más un `pg_dump`, que no se evaluó).

## 6. Hallazgos por severidad

| # | Severidad | Hallazgo | Evidencia |
|---|---|---|---|
| H1 | **CRÍTICO** | El esquema de producción no se puede reproducir desde git: faltan 29 migraciones con contenido propio (22 fundacionales, 4 de Calidad y 3 de Remitos fase 2) | §2.1, §5 |
| H2 | **ALTO** | La fuga de montos sigue abierta: `sics.final_amount` con 3 valores reales, legibles por API para Pañol, jefe/operativo de la planta, el solicitante y `ver-todas-sic`; y 2 notas con monto y proveedor en `sic_events`. Las precondiciones del DROP se cumplen | §3 |
| H3 | **ALTO** | El único respaldo en archivos del esquema fundacional está sin commitear (`~/sics-base-wt`, 21 archivos `??`) | `git status` en ese worktree |
| H4 | **MEDIO** | Módulo Calidad activo en producción sin código en main: 10 tablas y 12 RPCs de escritura habilitadas por defecto para admin y gerencia | §4.1 |
| H5 | **MEDIO** | Remitos fase 2 activo en producción sin pantallas en main; impacto sobre funciones de fase 1 no verificado | §4.2 |
| H6 | **MEDIO** | Hubo DDL aplicado fuera del registro de migraciones (`editar_sic_antes_de_compras`, 19-oct; quedó registrado recién con `modulo_obras`, 24-nov) | §2.2 |
| H7 | **MEDIO** | 0 de 52 versiones alineadas: el historial de la CLI es inutilizable y `db push` sería peligroso | §5 punto 6 |
| H8 | **BAJO** | 3 renombradas y 2 fusionadas: mismo SQL con otro nombre o en otro archivo, lo que confunde la conciliación | §2.1 |
| H9 | **BAJO** | `item_level_review` (+47) y `modulo_personal` (+12) difieren del SQL aplicado sin explicación verificada | §2.3 |
| H10 | **BAJO** | `lib/database.types.ts` no refleja la base real (faltan `cal_*` y fase 2; sobran columnas de monto a futuro) | §4.4 |
| H11 | **BAJO** | `register_shortfall` (SECURITY DEFINER) ejecutable por `anon`/PUBLIC; está protegida por `auth.uid()`. A profundizar en la Fase 1 | §4.4 |

**Fuera del alcance de esta fase y no verificado:** qué versión del front está desplegada en Vercel, backups/PITR de Supabase, configuración de Auth, contenido de las 3 notas con números sin clasificar, y efecto de Remitos fase 2 sobre funciones de fase 1.

