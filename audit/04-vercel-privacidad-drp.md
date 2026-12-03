# Auditoría SICS · Fase 4: Vercel, Auth, privacidad (Ley 25.326) y continuidad

Fecha: 2026-12-03 · Supabase `compras-ser-ind` (sa-east-1) · Vercel `compras-ser-ind` · Repo `main` @ **522164b** (ver §2).
Método: MCP de Vercel y de Supabase solo en lectura (proyecto, deploys, variables sin descifrar, errores de runtime, advisors), `SELECT` de metadatos y conteos, y lectura del código. No se cambió ninguna configuración, variable ni dato. **No se transcriben valores de secretos ni datos personales.**

> Nota legal: §4 es un análisis técnico frente a la Ley 25.326 y su normativa de seguridad. No reemplaza la opinión de un abogado. Las referencias normativas conviene validarlas con quien asesore a la empresa.

---

## 1. Bloque 0: cierre de pendientes

### 0.a Escrituras directas del front (sin RPC)

| Archivo:línea | Tabla | Operación | Quién la usa | Política que la permite |
|---|---|---|---|---|
| `components/ContractDetail.tsx:955` | `contract_documents` | insert | Módulo Contratos | `contract_documents_staff_all` |
| `components/ProviderRow.tsx:80, 87, 113` | `providers` | update | Módulo Proveedores | `providers_staff_all` |
| `components/ProviderRow.tsx:103` | `providers` | **delete** | Módulo Proveedores | `providers_staff_all` |
| `components/ProvidersManager.tsx:211` | `providers` | insert | Módulo Proveedores | ídem |
| `components/ProviderRow.tsx:137` / `:144`, `ProvidersManager.tsx:235` | `provider_category_links` | delete / insert | Módulo Proveedores | `provider_category_links_staff_all` |
| `components/ProviderRow.tsx:160` | `provider_comments` | insert | Módulo Proveedores | `provider_comments_staff_all` |
| `components/ProviderRow.tsx:184` | `provider_files` | insert | Módulo Proveedores | `provider_files_staff_all` |
| `components/ProviderCategoryPicker.tsx:31`, `ProvidersManager.tsx:356` / `:370` | `provider_categories` | insert / update | Módulo Proveedores | `provider_categories_staff_all` |
| `components/NotificationsBell.tsx:75` | `notification_reads` | upsert | Todos | `notification_reads_own` |
| `components/RoleSwitcher.tsx:23` | `profiles` | update (`acting_as_role`) | Admin ("Ver como") | `profiles_admin_write` |
| `components/UsersTable.tsx:70` | `profiles` | update (rol, área, planta, activo) | Admin (`/admin/usuarios`) | `profiles_admin_write` |
| `components/ProvisioningManager.tsx:92` / `:197` / `:220` | `user_provisioning` | insert / update / delete | Admin | `user_provisioning_admin_all` |
| `components/PlantsManager.tsx:24` / `:41` | `plants` | insert / update | Admin | `plants_admin_write` |
| `components/ProjectsManager.tsx:23` / `:36` | `projects` | insert / update | Admin | `projects_admin_write` |
| `components/ConfigForm.tsx:38` / `:43` | `app_settings` | update (umbral de Gerencia, dominios) | Admin | `app_settings_admin_write` |

**Conclusión para la Fase 1 A3:** de las 10 tablas de Contratos y facturas (`contracts`, `contract_items`, `contract_item_rates`, `contract_installments`, `contract_usage`, `contract_events`, `contract_alerts`, `provider_invoices`, `provider_invoice_lines` y `contract_documents`), **el front solo escribe directo en `contract_documents` (insert)**.
- Las otras 9 pueden pasar a **SELECT-only ya**, sin romper nada.
- `contract_documents` necesita antes una RPC `add_contract_document`.
- `item_catalog` tampoco recibe escrituras directas: puede pasar a SELECT-only.
- **Proveedores sí depende de escritura directa** en 5 tablas, incluido `delete` físico de proveedores. Hay que crear RPCs antes de restringir.
- Las escrituras de admin en `profiles`, `user_provisioning` y `app_settings` **no pasan por `user_management_log`**, a diferencia de las RPC `staff_*` de Gerencia.

### 0.b Remitos fase 2 sobre funciones de fase 1
Las 3 migraciones de fase 2 aplicadas en producción **sí modificaron objetos que usa `main`**:
- Redefinieron `remito_role()` (ahora lee `remito_staff` e incluye `panol_proyecto`) y `remito_cancel_dispatch()` (se niega si el despacho ya fue recibido en obra).
- Hicieron `ALTER TABLE` sobre 12 tablas `remito_*`.
- Borraron y recrearon **las 12 políticas de lectura** de Remitos, incluida `remito_files_storage_select`.

El front de `main` (fase 1) corre hoy sobre el esquema y las políticas de fase 2, que no están en git (Fase 0 H1/H5). Una base levantada desde `main` tendría otras políticas y otras funciones.

### 0.c Notas sin clasificar y reglas de `delete_sic_file`
**Notas:** fuera de las 2 ya conocidas (SIC-COMP-2026-0003), hay 4 notas que coinciden con el patrón amplio. **Ninguna tiene montos comerciales:**

| SIC | Tipo de evento | Contenido |
|---|---|---|
| SIC-INGE-2026-0002 (2 eventos) | `monto` | Texto fijo «Monto cargado», sin cifra |
| SIC-INGE-2026-0007 | `faltante` | Artículo y cantidades no entregadas |
| SIC-INGE-2026-0010 | `creada` | SIC hija del faltante, con artículo y cantidades |

**Reglas vigentes de `public.delete_sic_file`** (insumo para la Fase 1 A2):

| Tipo de archivo | Puede borrar | Estado de la SIC |
|---|---|---|
| `cotizacion`, `comparacion` | Compras, admin | `cotizando` |
| `orden_compra` | Compras, admin | `aprobada` |
| `remito` | Pañol (solo bienes), Compras, admin | `orden_emitida` |
| `factura` | Compras, admin | `orden_emitida`, `recibida` |
| `referencia` | Solicitante; admin en cualquier estado | `enviada`, `en_observacion`, `pendiente_aprobacion_jefe` |
| `certificado_calidad`, `otro` | **Solo admin** | Cualquiera |

Compras puede **subir** certificados de calidad (`attach_file`) pero **no borrarlos**. Para corregir A2 sin trabar al equipo:
- La política de Storage tiene que permitir exactamente lo mismo que esta tabla. Lo ideal es que el objeto lo borre el servidor recién después de que `delete_sic_file` lo apruebe.
- Revisar si Compras debería poder borrar `certificado_calidad`.

### 0.d Configuración viva de Supabase Auth

| Punto | Resultado | Cómo se verificó |
|---|---|---|
| Proveedores en uso | **Solo Google**: 8 identidades `google`, 0 usuarios con contraseña, 0 sin email confirmado | `auth.identities`, `auth.users` |
| ¿Email/Password habilitado? | **No se puede ver por MCP ni por SQL.** El advisor marca *Leaked Password Protection* desactivado, lo que no prueba que el proveedor Email esté activo | `get_advisors` |
| Site URL / Redirect URLs | **No visibles por MCP** | — |
| Vencimiento de sesión | **Sin time-box ni timeout de inactividad**: 9 sesiones activas, ninguna con `not_after`, la más vieja de 30 días, y 5 sin refrescar hace más de 7 días siguen vigentes | `auth.sessions` (agregados) |
| JWT expiry | No visible por MCP (el default de Supabase es 1 h; se renueva con el refresh token, que no vence) | — |
| MFA | 0 factores | `auth.mfa_factors` |
| Registro de auditoría de Auth | `auth.audit_log_entries` vacío | — |

**Pendiente manual en el dashboard de Supabase** (Authentication → Providers / URL Configuration / Sessions):
- Confirmar Email deshabilitado, o con "Confirm email" obligatorio.
- Revisar la lista de Redirect URLs (que no tenga comodines como `*.vercel.app`).
- Fijar time-box e inactividad de sesión.

---

## 2. Vercel: estado verificado

| Punto | Resultado |
|---|---|
| Deploy de Production activo | `dpl_84VRYAbr…`, rama `main`, commit **`522164b`** (2026-12-03 14:51), READY |
| ¿Coincide con `main`? | **Sí.** `main` local y `origin/main` están en `522164b`. Es un commit **posterior** a `f6c5869` (el de las fases 0 a 3) que solo toca `components/charts/DonutChart.tsx`; no vuelve a leer `sics.final_amount` ni `estimated_amount` |
| Deploys de Production anteriores | Rollback candidate: `f6c5869`. Los 15 últimos son todos de `main` |
| Errores de runtime, últimos 7 días | 0 |
| Dominios | `serind.miconect.com` (producción) y 3 de `*.vercel.app` (proyecto, equipo y `git-main`) |
| Protección de deploys | **Vercel Authentication (SSO) desactivada, Password Protection desactivada, Trusted IPs desactivada** |
| Previews vivos (READY) | 4, **todos con acceso público** (la app pide login, pero el deploy no tiene protección): `modulo-inicio` (`f6c5869`), **`modulo-calidad` (`43b5b45`)**, **`modulo-remitos` (`5b5780f`, fase 2)** y `modulo-remitos` (`ecda4a1`, fase 1) |
| Variables de entorno | Solo 2, ambas `NEXT_PUBLIC_` (URL de Supabase y clave publishable), **iguales en Production, Preview y Development**. No hay `service_role`, contraseña de base ni otra clave privada |
| ¿Previews contra la base productiva? | **Sí, todos.** Como las variables son las mismas, cada preview (incluidas Calidad y Remitos fase 2, con código que no está en `main`) **lee y escribe la base de producción** |
| Regiones | Funciones en `gru1` (São Paulo, `vercel.json`), Supabase en `sa-east-1` (São Paulo): misma región, latencia mínima |
| Sourcemaps | `productionBrowserSourceMaps` no está activado (default: no se publican) |
| Node | 24.x |

**Antes de `drop_montos_de_sics`:** el código de Production no usa las columnas. Los previews viejos de `modulo-remitos` y `modulo-calidad` son de noviembre, posteriores a la migración de montos privados del 12-oct. No se revisó su código línea por línea: conviene borrarlos o protegerlos antes del DROP para que no queden versiones paralelas contra la base.

---

## 3. Inventario de datos personales

| Dónde | Datos personales | Filas hoy | Quién accede (Fase 1) | Observaciones |
|---|---|---|---|---|
| `employees` | Apellido, nombre, **DNI, CUIL, fecha de nacimiento**, legajo, fechas de alta y baja, puesto, categoría | 5 | Módulo Personal (admin, Gerencia por defecto) | Sin domicilio ni teléfono (minimización correcta) |
| `employee_events` | Cambios con valores anterior y nuevo, exportaciones | 12 | Módulo Personal | Registro de modificaciones: sí. Registro de **lecturas**: no |
| `roster_exceptions` | Licencias, **enfermedad, accidente ART**, suspensión, motivo `salud` o `disciplinaria`, notas libres | 0 | Módulo Roster | **Datos sensibles (salud)** según el art. 2 de la Ley 25.326 cuando se carguen |
| `roster_rates`, `roster_day_records` | **Remuneración por hora**, horas trabajadas | 1 / — | Módulo Roster (sin permiso aparte para tarifas, Fase 1 M2) | |
| `profiles` | Email, nombre, rol, área, avatar | 8 | Propio; Gerencia, Compras y Pañol ven todos | |
| `user_provisioning` | Email, nombre, rol, área de personas **que todavía no entraron** | 38 | Admin, Gerencia | Sin plazo de retención: altas viejas quedan indefinidamente |
| `providers` | Contacto (nombre, email, teléfono), CUIT | 13 | Módulos Proveedores, Contratos, Compras | Datos de personas de contacto |
| `remito_dispatches` / `remito_egresses` | **Chofer: nombre y DNI**, patentes, **firma (imagen)** | 3 | Roles de Remitos | La firma es dato biométrico-gráfico; vive en Storage |
| `sic_events`, `contract_events`, etc. | Actor (uuid) + nombres desnormalizados (`*_by_name`) | — | Según módulo | Los nombres quedan copiados aunque el perfil se dé de baja |
| Storage `sic-files` (39), `contract-files` (15), `remito-files` (3), `avatars` | Cotizaciones, facturas, actas, fotos de carga y patentes, firmas, fotos de perfil | 57 | Ver Fase 1 §5 | Sin límite de tamaño ni MIME en 3 buckets |

**Exportaciones masivas:**
- Personal (`components/EmployeesList.tsx:71` → `lib/exportEmployees.ts`) a Excel: solo el módulo Personal. **Queda registro**: `log_employee_export` guarda quién y cuántas filas, pero no qué columnas ni a quiénes. Hoy hay 0 exportaciones registradas.
- **Contratos** (`ContractsList.tsx` → `lib/exportContracts.ts`), **SIC** (`ExportSicButton.tsx`, `SicsList.tsx`) y **horas de Roster** (`RosterHours.tsx`): **sin ningún registro**.
- **Inyección de fórmulas:** `xlsx` escribe celdas de texto, no fórmulas. `lib/csv.ts` (`downloadCsv`) solo se usa para descargar **plantillas vacías** (`ImportItemsModal.tsx:150`, `ImportObraModal.tsx:149`), así que no hay riesgo hoy. Si algún día exporta datos de usuarios, hay que neutralizar los valores que empiezan con `= + - @`.

**URLs firmadas:**
- 300 s para adjuntos de SIC, contratos y proveedores.
- 3600 s para archivos y firmas de Remitos y para avatares.

Razonable. Se generan en el servidor y solo para quien ya pasó la RLS.

**Brechas técnicas frente a la Ley 25.326 y su normativa de seguridad** (Disp. DNPDP 11/2006; verificar si rige la Res. AAIP 47/2018, que la habría reemplazado):

| Principio / obligación | Estado | Brecha |
|---|---|---|
| Finalidad y minimización (art. 4) | Bueno: el legajo no guarda domicilio, teléfono ni datos bancarios | `user_provisioning` y los perfiles inactivos se conservan sin plazo |
| Seguridad y confidencialidad (arts. 9 y 10) | RLS por módulo; montos y legajos restringidos | Fase 1 A1 (usuarios pausados), A2 (borrado de adjuntos); previews sin protección contra la base real |
| Datos sensibles: salud (arts. 2 y 7) | Aún sin datos | Cuando se carguen licencias médicas o ART en `roster_exceptions`: permiso propio, sin notas libres con diagnóstico, registro de accesos |
| Registro de accesos y modificaciones (normativa de seguridad, nivel medio o crítico) | Modificaciones sí (eventos por módulo) | **No hay registro de lecturas** de legajos, tarifas ni contratos; exportaciones registradas solo en Personal; el admin escribe directo sin rastro (Fase 2 F4) |
| Retención y supresión (art. 4 inc. 7, art. 16) | — | Sin política de baja: empleados en `baja`, choferes de remitos, firmas y fotos se conservan indefinidamente. No hay proceso para atender pedidos de acceso o supresión |
| Inscripción de bases (art. 21) | No verificable técnicamente | Confirmar con legales la inscripción ante la AAIP de las bases de Personal y Proveedores |
| Transferencia internacional (art. 12) | Datos en São Paulo (Supabase y Vercel), proveedores con sede en EE. UU. | Brasil y EE. UU. no figurarían entre los países considerados adecuados: hace falta consentimiento o cláusulas contractuales (validar con legales) |
| Respaldo y continuidad (deber de seguridad) | **Sin backups** (§5) | Ver §5 |

---

## 4. Continuidad (DRP) y backups

| Punto | Estado |
|---|---|
| Plan de Supabase | **Free** (organización `portal-minero-mvp`) |
| Backups diarios automáticos | **No disponibles en el plan Free** (Supabase da backups diarios desde Pro y PITR como complemento pago) |
| PITR | **No** (el `wal_level` es `logical`, pero el plan no ofrece PITR) |
| Pausa por inactividad | El plan Free **pausa el proyecto tras 1 semana sin actividad** |
| Tamaño | Base 18 MB; Storage 57 objetos (~8 MB) |
| Respaldo de Storage | Ninguno. Los backups de base de Supabase **no incluyen los archivos** de Storage en ningún plan |
| Fuente alternativa del esquema | Solo `supabase_migrations.schema_migrations` dentro de la misma base (Fase 0: el repo no reconstruye) |
| Extensiones | `pg_stat_statements`, `supabase_vault`; sin `pg_cron` (no hay tareas programadas de respaldo) |

**RPO y RTO reales hoy:**
- **RPO = sin límite (pérdida total).** Ante un `DELETE` o `UPDATE` masivo (por ejemplo, un admin desde la API, Fase 2 F11) o una corrupción, no hay copia a la que volver: ni de datos, ni de archivos.
- **RTO = indefinido.** Reconstruir el esquema exige rearmarlo desde `schema_migrations` (si la base sigue viva) y los datos no se pueden recuperar.
- Si el proyecto se borra o se pierde la cuenta, **se pierde todo**.

**Mínimo recomendado:**
1. Pasar `compras-ser-ind` a **Pro** (backups diarios de 7 días; PITR si se quiere RPO de minutos).
2. Mientras tanto, un `pg_dump` diario automatizado fuera de Supabase (GitHub Action o tarea programada con credenciales en un gestor de secretos, nunca en el repo), cifrado y con retención de 30 días o más.
3. Copia diaria de los 5 buckets (`supabase storage` o API S3) al mismo destino.
4. Probar una restauración en un proyecto aparte al menos una vez (sirve además de base de pruebas, que hoy no existe).

**Checklist de desacoplamiento para una segunda empresa (1 base + 1 deploy + 1 repo):**

| Acoplamiento | Dónde | Qué hacer |
|---|---|---|
| Nombre "Servicios Industriales" | `app/layout.tsx:15`, `app/login/page.tsx:62,66`, `components/AppShell.tsx:286,288,359,361`, `components/BrandLogoFull.tsx:7`, `lib/remitos.ts:227` (`REMITO_COMPANY_NAME`, sale en el remito impreso) | Variable `NEXT_PUBLIC_COMPANY_NAME` o tabla `company_settings` |
| Logos | `public/brand/*.svg` (5) | Carpeta por cliente o URL configurable |
| Colores del tema | `lib/theme.ts` (`THEME_COLORS`), `app/globals.css` | Tokens por cliente |
| Presentación | `app/presentacion/**` (textos y capturas de SerInd) | Excluir del template |
| Dominios permitidos y umbral de Gerencia | `app_settings` (datos) | Seed por cliente |
| Plantas y prefijos (`COMP`, `INGE`, …), proyectos | Datos | Seed por cliente |
| Aprovisionamiento de usuarios | Migración `seed_ser_ind_provisioning` (solo en la base, con correos reales) | No replicar; seed vacío |
| Esquema fundacional | Solo en la base y en `~/sics-base-wt` sin commitear (Fase 0 H1/H3) | Commitear y unificar migraciones |
| Proyecto Supabase, proyecto Vercel, dominio | `CLAUDE.md`, variables de Vercel, `serind.miconect.com` | Ya previsto en el modelo multiempresa: un proyecto por cliente |
| Flujograma y docs | `docs/flujograma-sic*`, `DESIGN.md`, `docs/rediseno-b` | Genéricos o por cliente |
| Comentario en migración | `supabase/migrations/20261001090000_contract_item_identification_fields.sql` | Revisar |

---

## 5. Hallazgos

### CRÍTICO

**P1 · Sin backups ni PITR: un error o un borrado no tiene vuelta atrás**
- *Evidencia:* organización en plan **Free**; sin backups diarios, sin PITR, sin copia de Storage. Además, la Fase 2 F11 muestra que un admin puede borrar SIC con su historial por API.
- *Escenario:* borrado accidental, corrupción por un bug de RPC, proyecto pausado o eliminado: pérdida total de SIC, contratos, facturas, legajos y adjuntos.
- *Remediación:* plan Pro (backups de 7 días) y evaluar PITR. Además, un `pg_dump` y una copia de buckets diarios externos y cifrados, con una prueba de restauración documentada (RPO objetivo ≤ 24 h; RTO ≤ 4 h).

### ALTO

**P2 · Previews públicos con código fuera de `main` contra la base de producción**
- *Evidencia:* Vercel Authentication, Password Protection y Trusted IPs desactivadas. Hay 4 previews vivos, entre ellos `modulo-calidad` y `modulo-remitos` (fase 2). Las variables son las mismas en Preview y Production.
- *Escenario:* cualquiera con la URL llega al login. Un usuario de la organización usa una versión no auditada que escribe en producción. Las ramas viejas siguen operando aunque `main` cambie (por ejemplo, después del DROP de montos).
- *Remediación:* activar **Vercel Authentication** para Preview (Settings → Deployment Protection). Borrar los deploys de ramas sin uso. Separar variables de Preview hacia una base de pruebas (proyecto Supabase aparte, idealmente restaurado del backup de P1).

**P3 · Sesiones sin vencimiento y configuración de Auth no verificada**
- *Evidencia:* sesiones de hasta 30 días sin `not_after`, 5 vigentes sin refrescar hace más de 7 días, 0 MFA. Proveedor Email, Redirect URLs y JWT no verificables por MCP. *Leaked Password Protection* desactivado.
- *Escenario:* un usuario pausado o un dispositivo perdido mantiene la sesión (agravado por la Fase 1 A1). Si Email está habilitado sin confirmación, alguien podría registrarse con uno de los 38 emails aprovisionados y heredar ese rol.
- *Remediación:* en el dashboard, dejar solo Google (o Email con confirmación), poner Redirect URLs exactas (sin comodines), y fijar time-box de sesión (por ejemplo 12 h) e inactividad (por ejemplo 30 min, alineado con el middleware). Activar Leaked Password Protection si queda Email. Cerrar sesiones al pausar a alguien.

**P4 · Remitos fase 2 cambió funciones y políticas que usa `main` sin estar en git**
- *Evidencia:* §0.b (`remito_role`, `remito_cancel_dispatch`, 12 políticas y 12 `ALTER TABLE`).
- *Escenario:* `main` se prueba contra un esquema distinto del que tendría una instalación nueva. Un rollback o una segunda empresa se comportarían diferente.
- *Remediación:* mergear las migraciones de fase 2 a `main` (aunque la UI siga en la rama) o revertirlas de forma controlada.

### MEDIO

**P5 · Sin registro de lecturas ni de exportaciones (salvo Personal) y escrituras de admin sin rastro**
- *Evidencia:* §3; `components/UsersTable.tsx:70`, `ConfigForm.tsx:38`, `ProvisioningManager.tsx`.
- *Remediación:*
  - Registrar exportaciones de Contratos, SIC y Roster con la misma RPC de log.
  - Mover las escrituras de admin a RPCs que registren en `user_management_log`, o agregar el trigger de auditoría de la Fase 2 F4.
  - Cuando haya datos de salud, registrar también las lecturas de `roster_exceptions` y `employees` (RPC de lectura que deje evento).

**P6 · Escritura directa en Proveedores (incluido borrado físico)**
- *Evidencia:* §0.a; `components/ProviderRow.tsx:103`.
- *Remediación:* crear RPCs `provider_*` y pasar las 5 tablas a SELECT-only. Baja lógica de proveedores (`active = false`) en vez de `delete`. Junto con esto, pasar ya a SELECT-only las 9 tablas de Contratos que no reciben escrituras directas y crear `add_contract_document`.

**P7 · Retención y transferencia internacional sin definir**
- *Evidencia:* §3.
- *Remediación:*
  - Política escrita de retención (por ejemplo, `user_provisioning` > 90 días, choferes y firmas de remitos > N años, legajos de baja según la ley laboral).
  - Tarea de depuración.
  - Procedimiento de acceso y supresión.
  - Validar con legales la inscripción de bases y el marco de transferencia a Brasil y EE. UU.

**P8 · Plan Free pausa por inactividad**
- *Remediación:* lo resuelve P1 (Pro). Si no, monitorear y avisar.

### BAJO

| # | Hallazgo | Remediación |
|---|---|---|
| P9 | `certificado_calidad` y `otro` solo los puede borrar admin, aunque Compras los sube | Decidir si Compras puede borrarlos en ciertos estados y reflejarlo en la RPC y en la política de Storage |
| P10 | Nombres desnormalizados (`*_by_name`) quedan aunque se suprima el perfil | Al atender una supresión, anonimizarlos también |
| P11 | URLs firmadas de 1 h para firmas de choferes | Bajar a 5 min como el resto |
| P12 | Dominio `compras-ser-ind-git-main-…vercel.app` público (alias de la rama `main`) | Cubierto por P2 (protección) |
| P13 | Organización de Supabase con nombre de otro proyecto (`portal-minero-mvp`) en plan Free compartido | Llevar SICS a una organización propia de la empresa (y facturación a su nombre) |

---

## 6. Orden sugerido (sin ejecutar)
1. **P1**: plan Pro, o al menos `pg_dump` y copia de buckets diarios, **antes de cualquier migración destructiva** (incluido `drop_montos_de_sics`).
2. **P2**: Vercel Authentication en Preview y limpieza de previews.
3. **P3**: configuración de Auth en el dashboard (5 minutos; requiere que Lisandro entre, el MCP no lo expone).
4. Fase 1 A3 + **P6**: SELECT-only en Contratos y RPCs para Proveedores.
5. **P4**, **P5**, **P7**.
