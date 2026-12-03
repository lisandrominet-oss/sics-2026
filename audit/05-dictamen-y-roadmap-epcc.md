# Auditoría SICS · Fase 5: dictamen y hoja de ruta de remediación

Fecha: 2026-12-03 · Sistema: SICS (`compras-ser-ind`, Vercel `compras-ser-ind`, repo `sics-2026` @ `522164b`).
Base: los cinco informes `audit/00` a `audit/04`, más una verificación de código hecha para esta consolidación (F3, §1.2 riesgo 3). Este documento **no ejecuta nada**: ordena el trabajo para hacerlo de a una tarea por sesión EPCC (*Explorar → Plan → OK de Lisandro → Código → OK → Commit*).

> La parte legal (Ley 25.326, Res. AAIP 47/2018, Disp. DNPDP 60-E/2016) es un encuadre técnico. La vigencia de cada norma y su aplicación a SerInd las tiene que validar un abogado.

---

## 1. Resumen ejecutivo

### 1.1 Calificación por eje

| Eje | Nota (1-10) | Semáforo | En una línea |
|---|---|---|---|
| Seguridad de base de datos y Auth | **6** | 🟡 | El diseño "todo por RPC con control en SQL" está bien hecho (151 funciones DEFINER, 0 sin control de rol, RLS en las 67 tablas), pero un usuario pausado sigue entrando, se pueden borrar adjuntos ajenos y 16 tablas aceptan escritura directa |
| Integridad financiera y control interno | **4** | 🔴 | La máquina de estados de la SIC es sólida, pero la cuenta corriente aprueba sin monto ni Gerencia, una sola persona de Compras puede cerrar el ciclo, los pagos dejan la deuda en cero sin comparar importes y el historial se puede adulterar |
| Código Next.js y dependencias | **6** | 🟡 | Sesión y autorización SSR correctas, sin secretos en el repo. `next` 14.2.15 tiene CVEs, hay un XSS posible por link de referencia, 80 errores de tipos ocultos y no hay cabeceras de seguridad |
| Privacidad (Ley 25.326 / Res. AAIP 47/2018) | **4** | 🔴 | Buena minimización en el legajo, pero sin registro de lecturas, exportaciones sin rastro (salvo Personal), sin política de retención y sin marco de transferencia internacional |
| Continuidad operativa / DevOps | **2** | 🔴 | Plan Free sin backups ni PITR, sin staging (todo se prueba sobre producción), previews públicos contra la base real y un esquema que no se puede reconstruir desde git |

**Promedio: 4,4 / 10.** El riesgo dominante no es un atacante externo: es **perder datos o tener inconsistencias financieras sin forma de volver atrás**.

### 1.2 Los 7 riesgos reales para SerInd

1. **Un error puede borrar todo y no hay copia** (AUD-01). Supabase está en plan Free: sin backups, sin PITR, sin copia de los 57 adjuntos, y el proyecto se pausa tras 7 días sin uso. Un `DELETE` de un admin por API (posible hoy, Fase 2 F11), un bug en una RPC o un proyecto borrado se llevan las SIC, contratos, facturas, legajos y documentos. *Evidencia: Fase 4 §4, `get_organization` → `plan: free`.*
2. **Se puede comprar por cualquier monto sin Gerencia** (AUD-05, AUD-06). Clasificar una SIC como cuenta corriente la aprueba **sin monto y sin el umbral de Gerencia**; el monto se carga después de la OC, se puede pisar y no queda el anterior. Además, un único usuario de Compras puede crear, cotizar, validar, ordenar, recibir y cerrar su propia SIC. *Evidencia: `classify_sic_current_account`, `set_sic_current_account_amount`, `technical_review`, `record_delivery` (Fase 2 F1/F2).*
3. **La deuda con proveedores puede figurar saldada sin estarlo** (AUD-07, AUD-08).
   - Un "pago" pasa las cuotas a `pagada` sin comparar importes; hay **1 caso real** de pago menor que la factura con la cuota en `pagada`.
   - La deuda en USD divide lo pagado por lo facturado **con bases distintas**: las líneas de factura guardan el neto sin IVA (`components/ContractDetail.tsx:1531`) y las de pago el total pagado (`:1686`). Un pago del ~83 % del total con IVA ya deja la deuda en cero.
   - Las facturas no tienen unicidad: un doble clic las duplica. Editar una factura le asigna el neto total a cada una de sus líneas.
4. **Montos visibles para quien no debería verlos** (AUD-17). La columna vieja `sics.final_amount` sigue viva con 3 montos reales, legibles por API para Pañol (de todas las plantas), operativos y jefes, más 2 notas con monto y proveedor. *Evidencia: Fase 0 §3.*
5. **El sistema no se puede reconstruir y todo se prueba en producción** (AUD-02, AUD-03).
   - 29 migraciones con contenido propio no están en `main`, y las 21 fundacionales recuperadas están sin commitear en una carpeta local.
   - Remitos fase 2 modificó funciones y políticas que usa `main`.
   - Hay 4 previews públicos (incluidos Calidad y Remitos fase 2) que escriben en la base real, y no existe un entorno de pruebas.
6. **Dar de baja a un empleado no le corta el acceso** (AUD-14, AUD-04). Pausar un usuario lo saca de la interfaz, pero su sesión sigue valiendo para leer SIC, montos y adjuntos por API (`my_role()` no mira `active`), y las sesiones no vencen: hay 5 vigentes sin uso hace más de 7 días.
7. **La documentación y el historial se pueden destruir o adulterar** (AUD-15, AUD-09).
   - Compras y Pañol pueden borrar cualquier adjunto de `sic-files`, y un solicitante puede habilitarse para borrar uno ajeno.
   - El admin puede editar o borrar `sic_events`, y quien tiene Contratos puede borrar `contract_events`.
   - No hay auditoría por trigger.

**Lo que está bien y hay que preservar:**
- Máquina de estados de la SIC con bloqueo de fila.
- Remitos (bloqueos, stock ≥ 0, recepción única) y Roster (solapamientos, tarifas versionadas, períodos cerrados).
- Obras atómico.
- Sin secretos en el repo ni en Vercel.
- Login limitado a Google y a 2 dominios.
- `getUser()` en el middleware.
- 0 `EXECUTE` dinámico.

---

## 2. Decisiones de negocio pendientes

Cada una bloquea una tarea de la Ola 3 (o la 2 en P9). La recomendación por defecto es lo que se implementaría si Lisandro dice "ok, la recomendada".

| # | Tema (ref.) | Pregunta | Recomendación por defecto |
|---|---|---|---|
| D1 | Tope de cuenta corriente (F2-F1) | ¿Hasta qué monto una SIC de cuenta corriente puede aprobarse sin Gerencia? | Nuevo `app_settings.cc_auto_approval_cap_ars` (arranca igual al umbral de Gerencia). Al clasificar se exige **monto estimado**; si lo supera o la SIC es en USD, pasa a `pendiente_aprobacion_gerencia`. Si el monto final excede lo aprobado en más de un X % (p. ej. 10 %), vuelve a Gerencia. Las compras chicas urgentes siguen sin frenarse |
| D2 | Segregación (F2-F2) con **1 solo usuario activo de Gerencia** | ¿Quién aprueba las SIC de Gerencia? ¿Compras puede recibir bienes? | (a) Compras **no** puede hacer la validación técnica ni la recepción de bienes de una SIC que creó; recibe Pañol o el jefe del área. (b) Gerencia **puede** aprobar su propia SIC solo si es el único aprobador activo: nota obligatoria y evento «autoaprobación por único aprobador», visible para admin. Se revisa cuando haya un segundo usuario de Gerencia |
| D3 | Retenciones y criterio de "pagada" (F2-F3) | ¿Las retenciones (Ganancias, IVA, IIBB, SUSS) cancelan saldo? ¿La deuda se mide con o sin IVA? | Sí: el pago registra **importe pagado + retenciones** (comprobantes de retención como líneas propias). "Pagada" = pagado + retenciones ≥ total de la factura − tolerancia. Deuda medida **con IVA** en numerador y denominador (`total_amount`), no mezclando neto y total |
| D4 | Tarifas de Roster (F1-M2) | ¿Quién ve y edita las tarifas por hora y cierra o reabre períodos? | Módulo nuevo `roster-tarifas`, solo admin y Gerencia por defecto. El roster operativo (asignaciones, horas) queda en `roster` |
| D5 | Edición después del jefe (F1-M4 / F2-F6) | ¿El solicitante puede cambiar artículos o cantidades en `enviada` sin re-aprobación? | Si cambian artículos o cantidades y el solicitante es operativo (o pañol): vuelve a `pendiente_aprobacion_jefe`. Cambios de asunto, fecha u obra no reinician |
| D6 | Alcance de Pañol (F1-M5 / B10) | ¿Pañol es central (todas las plantas) o por planta? ¿Necesita ver todos los perfiles? | Si es central, mantener la lectura de SIC pero **sin** `sics.final_amount` (se resuelve con el DROP) y quitar Pañol de `profiles_select_staff` (que vea solo los nombres que aparecen en sus SIC). Si es por planta, filtrar por `plant_id = my_plant_id()` |
| D7 | Borrado de certificados de calidad (F4-P9) | ¿Compras puede borrar `certificado_calidad` (hoy solo admin)? | Sí: Compras puede borrar certificados mientras la SIC no esté `cerrada` ni `anulada`. `otro` sigue siendo solo de admin |

Las decisiones que tocan roles, estados, el tope de Gerencia o avisos (D1, D2, D5, D6) obligan a actualizar el **flujograma** (`docs/flujograma-sic-src`).

### 2.1 Decisiones tomadas por Lisandro (2026-12-03)

Estas respuestas reemplazan las recomendaciones de la tabla anterior.

| # | Decisión | Efecto en la hoja de ruta |
|---|---|---|
| **D1** | **La cuenta corriente sigue sin tope** (política de la empresa). Solo se agrega historial de montos | AUD-05 pasa a **riesgo aceptado por la Dirección**. La tarea 3.1 se reduce a `sic_finance_history` append-only (cada cambio de monto con actor, fecha, valor anterior y nuevo). No cambia el flujograma |
| **D2** | **SIC creada por Compras:** no pasa por jefe ni por validación técnica (la crea quien compra), **pero si supera el umbral de Gerencia o es en USD, va a Gerencia**. **SIC creada por Gerencia:** no pasa por validación ni por el circuito; se aprueba directo y deja un evento visible. La recepción de bienes por Compras no se restringe | AUD-06 cambia de "restringir" a **circuito rápido por rol del solicitante** (riesgo de segregación aceptado). La tarea 3.2 implementa el atajo en `create_sic` / `compras_review_sic` / `submit_quotes` / `technical_review`, con un evento «Circuito abreviado: creada por Compras/Gerencia». Actualizar el flujograma |
| **D3** | **Criterio de sistemas profesionales** (SAP Ariba / Oracle NetSuite): todo se mide contra el **total de la factura con IVA**. La factura queda *pagada* cuando pagos + retenciones + notas de crédito aplicadas cubren el total (con tolerancia). Si no alcanza, queda *pagada parcialmente* con saldo pendiente | La tarea 3.4 suma: retenciones como componente del pago, estado de pago parcial, deuda en USD con la misma base (total con IVA) en numerador y denominador, y validación de la factura pagada |
| **D4** | **Las tarifas y los cierres de Roster los manejan quienes tienen el módulo Roster**, como hoy | AUD-19 pasa a **aceptado**: no se crea `roster-tarifas`. Solo se documenta que `roster_require_rates` y `roster_require_write` son equivalentes a propósito |
| **D5** | **Vuelve al jefe si cambian ítems:** si un operativo (o pañol) cambia artículos o cantidades en `enviada`, la SIC vuelve a `pendiente_aprobacion_jefe`. Asunto, fecha u obra no reinician | Tarea 3.9a en `update_sic_details`. Actualizar el flujograma |
| **D6** | **Pañol funciona como un operativo:** puede crear SIC de su planta, que van al jefe del área, y ve lo mismo que un operativo. **Lo único extra:** ve las SIC de todas las plantas a partir de que tienen orden emitida, para poder recibirlas, y **puede ver los montos** de esas SIC. **Deja de ver la lista completa de usuarios** (solo los nombres que aparecen en sus SIC) | **Revierte la decisión del 12-oct "Pañol solo recepción"** y parte de "montos privados" para Pañol. La tarea 3.9b toca `create_sic` (agregar `panol` con el circuito del operativo), `is_area_member_of_plant` / políticas de lectura de planta para Pañol, `can_read_sic_finance` (Pañol en las SIC que puede ver) y `profiles_select_staff` (quitar `panol`, sumar lectura de actores de sus SIC). AUD-21 pasa a implementar esta regla. Actualizar el flujograma |
| **D7** | **Compras puede borrar certificados de calidad** mientras la SIC no esté cerrada ni anulada. `otro` sigue siendo solo de admin | Se incorpora a la tarea 2.5 (regla de `delete_sic_file` + política de Storage) |

**Pendiente de precisar en la tarea 3.9b (D6):** "a partir de que tienen orden emitida" es la lectura actual (`orden_emitida`, `recibida`, `cerrada`, solo bienes). Si Lisandro quiso decir desde `enviada` (antes de la OC), se ajusta en el plan de esa sesión.

---

## 3. Matriz maestra de hallazgos (deduplicada)

Esfuerzo: S ≤ ½ sesión · M = 1 sesión · L = varias. Regresión: riesgo de romper algo que hoy funciona.

| ID | Referencias originales | Dominio | Hallazgo | Sev. | Esf. | Regr. | Ola |
|---|---|---|---|---|---|---|---|
| AUD-01 | F4-P1, F4-P8, F4-P13 | Continuidad | Plan Free: sin backups, sin PITR, sin copia de Storage, pausa por inactividad, organización ajena | **CRÍTICO** | S | Bajo | 0 |
| AUD-02 | F0-H1, H3, H5, H6, H7, H8, H9, F4-P4, F4-§0.b | Migraciones | Esquema no reproducible desde git; 21 fundacionales sin commitear; Remitos f2 y Calidad fuera de `main`; versiones desalineadas; DDL fuera de registro | **CRÍTICO** | L | Medio | 2 |
| AUD-03 | F4-P2, F4-P12 | DevOps | Previews públicos con código fuera de `main` contra producción; sin staging | ALTO | S + M | Bajo | 0 (protección) / 2 (staging) |
| AUD-04 | F4-P3, F1-M6, F3-H11 | Auth | Sesiones sin vencimiento; Email, Redirect URLs y JWT sin verificar; 0 MFA | ALTO | S | Bajo | 0 |
| AUD-05 | F2-F1 | Control interno | Cuenta corriente aprueba sin monto ni Gerencia; monto sin historial | **CRÍTICO** → *riesgo aceptado (D1)*; queda el historial | S | Bajo | 3 |
| AUD-06 | F2-F2 | Control interno | Compras cierra el ciclo sola; Gerencia aprueba lo propio | ALTO → *riesgo aceptado (D2)*; circuito abreviado con evento | M | Medio | 3 |
| AUD-07 | F2-F3, F2-F14, *nuevo: bases IVA* | Contratos | Pago marca `pagada` sin comparar; deuda con neto vs. total; anulación con pagos vigentes | ALTO | M | Medio | 3 (D3) |
| AUD-08 | F2-F5, F2-F10 | Contratos | Facturas sin unicidad ni idempotencia; edición pisa todas las líneas; carrera al recalcular cuotas | ALTO | M | Medio | 3 |
| AUD-09 | F2-F4, F2-F11, F2-F16 | Auditoría | Eventos editables o borrables; sin `audit_log`; montos sin historial; borrado físico de SIC y contratos | ALTO | L | Medio | 3 |
| AUD-10 | F2-F7 | Contratos | Deuda USD recalculable hacia atrás (tarifas y horas); sin subtotal USD ni diferencia de cambio | MEDIO | M | Medio | 3 |
| AUD-11 | F2-F9, F2-F15 | Datos financieros | Montos sin CHECK ni escala; `float` en el front; `accept_installment_difference` sin validar | MEDIO | M | Medio | 3 |
| AUD-12 | F2-F8, F1-B1 | SIC | Recepción con cantidades negativas, sin idempotencia ni rastro de sobre-entrega | MEDIO | S | Bajo | 3 |
| AUD-13 | F2-F6, F1-M4 | SIC | Edición post-jefe en `enviada` sin re-aprobación | MEDIO | S | Bajo | 3 (D5) |
| AUD-14 | F1-A1 | RLS | `my_role()` no filtra `active`: usuario pausado conserva acceso por API | ALTO | S | Bajo | 1 |
| AUD-15 | F1-A2, F3-H5 (parte), F4-§0.c | Storage | Borrado de adjuntos ajenos (política amplia + IDOR por `attach_file` + front borra antes de autorizar) | ALTO | M | Medio | 2 |
| AUD-16 | F1-A3, F4-P6, F4-§0.a | RLS | 16 tablas con política `ALL` por módulo. **(a)** 10 sin escritura directa → SELECT-only; **(b)** `contract_documents` + 5 de Proveedores necesitan RPCs (incluida baja lógica) | ALTO | S (a) / M (b) | Bajo (a) / Medio (b) | 1 (a) / 3 (b) |
| AUD-17 | F0-H2, F4-§0.c | Confidencialidad | `sics.final_amount` con 3 montos y 2 notas con monto y proveedor legibles por roles sin permiso | ALTO | S | Bajo | 2 |
| AUD-18 | F1-M1, F0-H11, F1-B3 | Privilegios | Default privileges dan `EXECUTE` a `anon`; `register_shortfall` abierta; triggers ejecutables; `TRUNCATE` a `anon`/`authenticated` | MEDIO | S | Bajo | 1 |
| AUD-19 | F1-M2 | Roster | Tarifas y cierres sin permiso propio | MEDIO → *aceptado (D4)* | — | — | Sin tarea |
| AUD-20 | F0-H4, F1-M3 | Calidad | Módulo vivo en producción sin UI en `main` (12 RPCs de escritura) | MEDIO | S | Bajo | 2 |
| AUD-21 | F1-M5, F1-B10 | RLS | Pañol lee SIC y avisos de todas las plantas y todos los perfiles | MEDIO → se reemplaza por la regla D6 | M | Medio | 3 (3.9b) |
| AUD-22 | F1-B5 | RLS | Usuarios sin rol leen plantas, proyectos, nodos y catálogo | BAJO | S | Bajo | 4 |
| AUD-23 | F1-B6, F4 (`acting_as_role` = 1) | Auth | "Ver como" persistido y no fiel a la RLS | BAJO | S | Bajo | 0 (limpiar) / 4 |
| AUD-24 | F1-B7 | Módulos | `staff_set_user_modules` no acepta `remitos` | BAJO | S | Bajo | 2 |
| AUD-25 | F1-B8 | Obras | Ingeniería edita el plan de cualquier proyecto | BAJO | S | Bajo | 4 |
| AUD-26 | F1-B9 | Usuarios | Gerencia puede editar o pausar a otro de Gerencia | BAJO | S | Bajo | 4 |
| AUD-27 | F1-B2 | Storage | Rutas sin validar en `return_contract`, `record_contract_usage` y facturas | BAJO | S | Bajo | 3 |
| AUD-28 | F1-B4 | Storage | 3 buckets sin límite de tamaño ni MIME | BAJO | S | Bajo | 2 |
| AUD-29 | F3-H1 | Dependencias | `next` 14.2.15 con CVEs (bypass de middleware, DoS RSC) y rama sin soporte | ALTO | S | Medio | 1 |
| AUD-30 | F3-H2, F3-H14 | XSS | `reference_link` sin validar en `href`; 2 links actuales sin esquema | ALTO | S | Bajo | 1 |
| AUD-31 | F3-H3 | SSR | `getCurrentProfile()` confía en la cabecera `x-profile` | MEDIO | S | Medio | 1 |
| AUD-32 | F3-H4 | HTTP | Sin CSP ni cabeceras de seguridad | MEDIO | S | Medio | 1 |
| AUD-33 | F3-H5 | Código | Éxito falso (`ContractsList.tsx:205`) y 31 lecturas sin `error` | MEDIO | S | Bajo | 2 |
| AUD-34 | F3-H6, F0-H10 | Tipos | 80 errores de `tsc` ocultos por `ignoreBuildErrors`; `database.types.ts` desactualizado | MEDIO | L | Medio | 4 |
| AUD-35 | F3-H7, F3-H8 | Performance | N+1 en detalle de contrato y URLs firmadas una por una | BAJO | S | Bajo | 4 |
| AUD-36 | F3-H9 | Importación | Sin límite de tamaño de archivo | BAJO | S | Bajo | 4 |
| AUD-37 | F3-H10 | Dependencias | `xlsx` 0.18.5 abandonada (CVEs no alcanzables) | BAJO | S | Bajo | 4 |
| AUD-38 | F3-H12 | Repo | `e2e/specs` vacía; `eslint-disable` sin ESLint | BAJO | S | Bajo | 4 |
| AUD-39 | F3-H13 | Secretos | Clave publishable en el historial (pública por diseño) | BAJO | — | — | Sin acción (documentado) |
| AUD-40 | F4-P5 | Privacidad | Sin registro de lecturas; exportaciones sin log (salvo Personal); escrituras de admin sin rastro | MEDIO | M | Bajo | 4 (y 3 vía AUD-09) |
| AUD-41 | F4-P7 | Privacidad | Sin política de retención ni de supresión; inscripción de bases y transferencia internacional sin definir | MEDIO | M | Bajo | 4 |
| AUD-42 | F4-P10, F4-P11 | Privacidad | Nombres desnormalizados quedan tras una supresión; URLs firmadas de 1 h para firmas | BAJO | S | Bajo | 4 |
| AUD-43 | F4 §4 (checklist) | Multi-empresa | Marca SerInd en 6 archivos y el remito impreso, logos, colores y seeds | BAJO | M | Bajo | 4 |
| AUD-44 | F2-F12, F2-F13 | Integridad | Sin restricción de exclusión en Roster; sin UNIQUE de respaldo en `remito_receptions` | BAJO | S | Bajo | 4 |
| AUD-45 | F2-F17 | Obras | Re-importación con cambio de tipo deja SIC en el nodo inactivo sin aviso | BAJO | S | Bajo | 4 |
| AUD-46 | F4-P9 | Storage | Certificados de calidad: solo admin los borra | BAJO | S | Bajo | 2 (D7) |

**Totales:** 3 CRÍTICOS · 12 ALTOS · 14 MEDIOS · 17 BAJOS = **46 hallazgos únicos**, a partir de los 74 hallazgos numerados de las fases 0 a 4 (más los cierres del Bloque 0 y la verificación de bases de IVA hecha en esta fase).

---

## 4. Protocolo para dejar de trabajar sobre producción

### (a) Primer respaldo externo completo (SQL + Storage)
Lo ejecuta **Lisandro en su terminal**: las credenciales las ingresa él y nunca pasan por el chat ni por el repo.

1. **Preparar herramientas** (una vez):
   ```bash
   brew install postgresql@17 awscli age
   ```
2. **Carpeta fuera del repo:**
   ```bash
   mkdir -p ~/respaldos-sics/2026-12-xx && cd ~/respaldos-sics/2026-12-xx
   ```
3. **Cadena de conexión:** en Supabase → *Connect* → *Session pooler* (IPv4). Cargarla sin que quede en el historial:
   ```bash
   read -s SUPABASE_DB_URL && export SUPABASE_DB_URL
   ```
4. **Base completa** (formato custom, sirve para `pg_restore` selectivo):
   ```bash
   /opt/homebrew/opt/postgresql@17/bin/pg_dump "$SUPABASE_DB_URL" -Fc --no-owner --no-privileges -f sics-completo.dump
   ```
5. **Esquema legible y registro de migraciones** (para la conciliación de git):
   ```bash
   /opt/homebrew/opt/postgresql@17/bin/pg_dump "$SUPABASE_DB_URL" --schema-only --no-owner -n public -f sics-esquema-public.sql
   ```
   ```bash
   /opt/homebrew/opt/postgresql@17/bin/pg_dump "$SUPABASE_DB_URL" --data-only -n supabase_migrations -f sics-migraciones.sql
   ```
6. **Verificar el dump:**
   ```bash
   /opt/homebrew/opt/postgresql@17/bin/pg_restore --list sics-completo.dump | grep -c "TABLE DATA"
   ```
   Debe listar las 67 tablas de `public` más las de `auth`, `storage` y `supabase_migrations`. Anotar el resultado.
7. **Storage:** Supabase → *Storage → Settings → S3 Connection* → habilitar y crear una *access key*; guardar la clave secreta en el gestor de contraseñas. Después, por cada bucket (`sic-files`, `contract-files`, `remito-files`, `avatars`, `provider-files`):
   ```bash
   aws s3 sync s3://sic-files ./storage/sic-files --endpoint-url https://tzwduipcmtulcutijjxc.storage.supabase.co/storage/v1/s3 --region sa-east-1 --profile sics-backup
   ```
   Verificar los conteos esperados hoy: 39, 15, 3, 0 y 0 (**57 archivos**):
   ```bash
   find storage -type f | wc -l
   ```
8. **Cifrar y guardar fuera de la máquina** (disco externo o Drive de la empresa):
   ```bash
   cd .. && tar czf - 2026-12-xx | age -p > sics-2026-12-xx.tar.gz.age
   ```
9. **Desde ese momento:** respaldo diario automático (plan Pro) y un `pg_dump` + `aws s3 sync` semanal manual o programado fuera de Supabase, con 30 días de retención. Probar una restauración cada trimestre: el paso (c) es la primera.

### (b) Resguardar `~/sics-base-wt` y conciliar las 80 migraciones en git
1. **Copia de seguridad inmediata** de los 21 archivos (sin tocar git):
   ```bash
   cp -R ~/sics-base-wt/supabase/migrations ~/respaldos-sics/sics-base-wt-migrations-2026-12-xx
   ```
2. **Rama de conciliación** desde `main`: `reconciliar-migraciones` (sesión EPCC, con plan aprobado).
3. **Fuente de verdad = la base.**
   - Generar desde `supabase_migrations.schema_migrations.statements` (solo `SELECT`) los **80 archivos** con **versión y nombre exactos** de la base (`<version>_<name>.sql`). Eso incluye las 22 fundacionales, las 3 de Remitos fase 2 y las 4 de Calidad.
   - **Excepción:** `20260914155608_seed_ser_ind_provisioning.sql` se versiona **vacío**, con un comentario que explica que su contenido (correos reales) vive solo en la base. Su versión queda registrada para que la CLI no la vuelva a aplicar.
4. **Contrastar** los 21 de `~/sics-base-wt` contra lo generado (mismo hash sin comentarios ni espacios, como en la Fase 0). Las diferencias se documentan.
5. **Los 52 archivos actuales:**
   - Los que tienen su par idéntico se reemplazan por la versión con timestamp de la base.
   - Las 3 renombradas y `editar_sic_antes_de_compras` se eliminan: su contenido ya está en las migraciones reales.
   - `drop_montos_de_sics` y `limpiar_notas_con_monto` se renombran con timestamps **posteriores** a `20261201162149` y quedan como **pendientes**.
6. **Verificar:**
   - `supabase migration list --db-url "$SUPABASE_DB_URL"`: 80 aplicadas y 2 pendientes.
   - Aplicar todo en Staging (paso c) y comparar `pg_dump --schema-only -n public` de producción contra Staging: sin diferencias, salvo datos.
7. **Regla de oro desde ahí:** toda DDL pasa por `apply_migration` con el **mismo nombre y versión** que el archivo, se commitea el mismo día y **nunca** se aplica DDL con `execute_sql`. Esto se agrega a `CLAUDE.md`.

### (c) Levantar Staging en Supabase sin PII real
1. **Proyecto nuevo** `compras-ser-ind-staging` en la organización Pro (región `sa-east-1`).
2. **Esquema:** aplicar las 80 migraciones del repo (`supabase db push --db-url <staging>`). Es la prueba de que la conciliación (b) reconstruye el sistema.
3. **Datos sin PII:**
   - Seed sintético en `supabase/seed.sql` (versionado): plantas con prefijos, proyectos de ejemplo, `app_settings` con `allowed_email_domains = ["test.invalid", …]`, proveedores ficticios y SIC de ejemplo en todos los estados.
   - **No** restaurar `employees`, `profiles`, `user_provisioning`, proveedores ni remitos reales. Si alguna vez hace falta volumen real, restaurar el dump en un proyecto aparte y correr antes un script de anonimización (DNI, CUIL, nombres, emails, choferes, firmas).
4. **Usuarios de prueba:** en **Staging únicamente**, habilitar el proveedor Email (con confirmación desactivada) y crear usuarios `rol@test.invalid` para cada rol. En producción sigue solo Google.
5. **Conectar el front:**
   - En Vercel, las variables de **Preview** y **Development** apuntan a Staging; **Production** sigue con producción.
   - `.env.local` también a Staging (lo edita Lisandro; Claude no lo lee).
   - En Staging Auth, Redirect URLs de `localhost` y del dominio de previews.
6. **Cambiar las reglas del proyecto** (`CLAUDE.md` y `~/.claude/CLAUDE.md`):
   - "El dev server y las pruebas usan **Staging**".
   - "Las RPC y migraciones se prueban en Staging con usuarios de prueba, **no** en transacciones reversibles sobre producción".
   - "Producción: solo lectura salvo la migración aprobada".
7. **Opcional (Pro):** Supabase Branching para una base efímera por PR, cuando el flujo esté estable.

---

## 5. Hoja de ruta en olas atómicas

Cada tarea es una sesión EPCC independiente (*Explorar → Plan → OK → Código → OK → Commit*). El formato es: **ID · Título** (AUD) · qué · cómo se verifica · dependencia.

> **Regla de bloqueo:** ninguna migración destructiva (DROP, UPDATE masivo, cambio de políticas que quite permisos) se ejecuta antes de que **0.1 y 0.2** estén hechas y verificadas. Las tareas SQL de la Ola 1 se prueban con el protocolo actual (transacción reversible con usuarios simulados) **solo después del respaldo**. Desde la Ola 2 (Staging listo) se prueban en Staging.

### Ola 0 · Contención manual y cero riesgo (día 1, sin tocar código de negocio)
La ejecuta Lisandro en los paneles. Claude puede acompañar y verificar en solo lectura.

- **0.1 · Plan Pro y organización propia** (AUD-01). Pasar la organización de Supabase a **Pro**. Evaluar transferir `compras-ser-ind` a una organización a nombre de SerInd en lugar de `portal-minero-mvp`. *Verificación:* `get_organization` → `plan: pro`; en el panel aparecen los backups diarios.
- **0.2 · Primer respaldo externo completo** (AUD-01). Protocolo §4(a), pasos 1 a 8. *Verificación:* el dump lista las tablas y Storage tiene 57 archivos; el archivo cifrado queda fuera de la Mac.
- **0.3 · Proteger previews en Vercel** (AUD-03). *Settings → Deployment Protection → Vercel Authentication: Standard Protection*. Borrar los 4 previews de `modulo-inicio`, `modulo-calidad` y `modulo-remitos` (×2). *Verificación:* `get_project` → `ssoProtection.enabled = true`; `list_deployments target=preview` vacío o protegido.
- **0.4 · Revisar Supabase Auth en el panel** (AUD-04).
  - *Providers:* solo Google; Email deshabilitado (o con "Confirm email").
  - *URL Configuration:* Site URL `https://serind.miconect.com`; Redirect URLs exactas (`https://serind.miconect.com/auth/callback`, `http://localhost:3000/auth/callback`), **sin comodines**.
  - *Sessions* (con Pro): time-box de 12 h e inactividad de 30 min (alineado con la app).
  - *Verificación:* anotar la configuración final en `audit/04` (anexo).
- **0.5 · Limpiar "Ver como"** (AUD-23). El admin vuelve a "Administrador" en el selector. *Verificación:* 0 perfiles con `acting_as_role` no nulo.
- **0.6 · Reglas temporales para el equipo.**
  - No usar "pausar usuario" como baja hasta la tarea 1.1. Si hay que dar de baja a alguien ya, pausarlo **y** borrar sus sesiones en *Auth → Users*.
  - No correr `supabase db push` contra producción.
  - Ninguna migración destructiva hasta que 0.1 y 0.2 estén hechas.
- **0.7 · Versionar la auditoría.** Commit de `audit/00` a `audit/05` (con el OK de Lisandro) y push desde GitHub Desktop.

### Ola 1 · Blindaje rápido en SQL y parches críticos de código
- **1.1 · `my_role()` exige `active`** (AUD-14). Una línea en la función. *Verificación:* con un usuario simulado inactivo, 0 filas en `sics` y `sic_finance`; los activos siguen igual.
- **1.2 · Revocar `anon`, privilegios por defecto, triggers y TRUNCATE** (AUD-18). `revoke execute … from public, anon` en `register_shortfall` y las funciones trigger; `alter default privileges … revoke execute on functions from public, anon`; `revoke truncate … from anon, authenticated`. *Verificación:* advisor `anon_security_definer_function_executable` en 0.
- **1.3 · SELECT-only en 10 tablas sin escritura directa** (AUD-16a): `contracts`, `contract_items`, `contract_item_rates`, `contract_installments`, `contract_usage`, `contract_events`, `contract_alerts`, `provider_invoices`, `provider_invoice_lines` e `item_catalog`. *Verificación:* recorrer en el navegador alta de contrato, factura, pago, anulación, diferencia, renovación, devolución, alerta atendida y catálogo (todas por RPC); intento de `update` directo por API rechazado.
- **1.4 · `next@14.2.35`** (AUD-29). *Verificación:* `npx tsc --noEmit` sin errores nuevos (≤ 80), build y prueba en el navegador de login, SIC y contratos.
- **1.5 · Eliminar `x-profile` y usar `React.cache()`** (AUD-31). `getCurrentProfile()` envuelta en `cache()` (una consulta por request, revalidada con `getUser()`). El middleware deja de setear la cabecera y **borra** cualquier `x-profile` entrante. *Verificación:* un request con `x-profile` falso no cambia la UI; tiempos de navegación similares.
- **1.6 · Cabeceras HTTP** (AUD-32). `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` y `frame-ancestors 'none'` ya. CSP completa primero en modo `Report-Only` y después en enforce. *Verificación:* `curl -I` en producción; consola del navegador sin bloqueos.
- **1.7 · Sanear `reference_link`** (AUD-30).
  1. Normalizar las 2 filas existentes sin esquema (anteponer `https://`), con OK explícito y después del respaldo.
  2. `CHECK (reference_link IS NULL OR reference_link ~* '^https?://')` como `NOT VALID` + `VALIDATE`.
  3. Validación en `create_sic` y `update_sic_details`.
  4. Validación con `new URL()` en el front y `rel="noopener noreferrer"`.

  *Verificación:* un link `javascript:` es rechazado por la base y por el front; los 2 links actuales abren bien.

### Ola 2 · Git, Staging y cierre de fugas y adjuntos
- **2.1 · Resguardar y commitear `~/sics-base-wt`** (AUD-02). Protocolo §4(b), paso 1, y commit en su rama.
- **2.2 · Conciliar las 80 migraciones en `main`** (AUD-02, AUD-20, AUD-24). Protocolo §4(b) completo, incluidos Remitos fase 2 y Calidad. Sumar `remitos` a `staff_set_user_modules`. Decidir si Calidad queda deshabilitado por defecto (`module_default`) hasta tener UI. *Verificación:* `migration list` 80/80 y diff de esquema contra Staging vacío.
- **2.2b · Causa raíz de la deriva: skill `migracion-sql`** (AUD-02). Hoy la skill elige el timestamp del archivo antes de aplicar y `apply_migration` registra otra versión en la base: por eso las versiones coinciden 0 de 52. La skill pasa a:
  1. Aplicar con `apply_migration`.
  2. Leer la versión real con `list_migrations`.
  3. Renombrar el archivo a `<version_real>_<name>.sql`.
  4. Desde 2.3, probar en Staging en vez de `BEGIN…ROLLBACK` sobre producción.

  *Verificación:* la próxima migración queda con la misma versión en el repo y en la base.
- **2.3 · Staging operativo** (AUD-03). Protocolo §4(c) completo y cambio de reglas en `CLAUDE.md`. *Verificación:* login con un usuario de prueba en un preview contra Staging.
- **2.4 · Ejecutar `drop_montos_de_sics` + `limpiar_notas_con_monto`** (AUD-17).
  - *Antes:* respaldo fresco, previews viejos borrados (0.3) y ensayo en Staging.
  - *Después:* regenerar `database.types.ts` y recorrer tablero, SIC, inicio y exportación.
  - *Verificación:* `sics.final_amount` no existe y 0 notas con monto.
- **2.5 · Arreglo integral de `sic-files`** (AUD-15, AUD-28, AUD-46 / D7). Orden obligatorio:
  1. `attach_file` valida `p_storage_path LIKE p_sic_id || '/' || p_file_type || '/%'` y que el objeto exista con `owner_id = auth.uid()`.
  2. En el front (`components/SicActions.tsx:184` y `:1217`), llamar **primero** a `delete_sic_file` y **solo si tiene éxito** a `storage.remove()`.
  3. La política DELETE de `storage.objects` en `sic-files` exige `NOT EXISTS (SELECT 1 FROM public.sic_files f WHERE f.storage_path = objects.name)` **y** (rol autorizado según la tabla de `delete_sic_file` **o** `owner_id = auth.uid()`).

  **No** restringir solo a `owner_id` (rompería los borrados legítimos de Compras y admin). **Nunca** `DELETE FROM storage.objects` por SQL. Sumar límites de tamaño y MIME a los 3 buckets.

  *Verificación en Staging:* cada rol borra solo lo que permite la tabla; un objeto con fila viva no se puede borrar.
- **2.6 · Errores visibles** (AUD-33). `ContractsList.tsx:205` y lecturas sin `error` en SIC y contratos. *Verificación:* forzar un error en Staging y ver el aviso de error, no el de éxito.

### Ola 3 · Integridad financiera, control interno y auditoría inmutable
- **3.1 · Historial de montos de la SIC** (AUD-05 / D1: sin tope por decisión de la Dirección). Tabla `sic_finance_history` append-only, alimentada por trigger en `sic_finance` (actor, fecha, monto anterior y nuevo, motivo). Visible solo para quien ya puede ver montos.
- **3.2 · Circuito abreviado por rol del solicitante** (AUD-06 / D2).
  - SIC de Compras: saltea jefe y validación técnica; va a Gerencia si supera el umbral o es en USD.
  - SIC de Gerencia: aprobación directa.
  - Ambas dejan el evento «Circuito abreviado». Actualizar el flujograma.
- **3.3 · Facturas: unicidad parcial e idempotencia** (AUD-08).
  - Columnas normalizadas: `cbte_letra` (A/B/C/M/E), `punto_venta`, `numero`.
  - Índice **único parcial** `(provider_id, kind, cbte_letra, punto_venta, numero) WHERE status = 'vigente' AND kind IN ('factura','nota_credito')`, que permite recargar una anulada.
  - `client_request_id` único para todos los comprobantes.
  - `update_provider_invoice` sin pisar líneas.
  - `FOR UPDATE` sobre las cuotas del período.
- **3.4 · Pagos, retenciones y deuda USD** (AUD-07, AUD-10 / D3).
  - Retenciones como cancelación válida.
  - "Pagada" con importe comparado.
  - **Misma base** (total con IVA) en pagado / facturado.
  - Validar la factura pagada (proveedor, tipo, vigente).
  - Persistir `subtotal_usd` y `expected_usd` al facturar.
  - Bloquear tarifas y horas retroactivas en períodos con comprobantes.
- **3.5 · Montos con escala y CHECK** (AUD-11). `numeric(14,2)` y `numeric(12,4)` para el dólar, `CHECK` de signo, `round()` en las RPC y strings decimales en `ContractDetail.tsx`.
- **3.6 · RPCs de Proveedores y documentos de contrato** (AUD-16b, AUD-27). `add_contract_document` y `provider_*` (alta, edición, categorías, comentarios, archivos, **baja lógica**), validación de rutas y SELECT-only en las 6 tablas restantes.
- **3.7 · Auditoría inmutable** (AUD-09).
  - Tablas de eventos append-only (sin UPDATE ni DELETE para ningún rol).
  - Tabla `audit_log` sin políticas de escritura, alimentada por un trigger `SECURITY DEFINER` (actor `auth.uid()`, `now()`, `to_jsonb(old)`, `to_jsonb(new)`) sobre `sics`, `sic_items`, `sic_finance`, `profiles`, `app_settings`, `contracts`, `provider_invoices` y `contract_installments`.
  - `BEFORE DELETE` que impida el borrado físico de SIC no borrador y de contratos con eventos.
- **3.8 · Recepción robusta** (AUD-12). `CHECK (received_quantity >= 0)`, validación en `record_delivery` y evento cuando se recibe de más.
- **3.9 · Decisiones de alcance**, una sesión cada una y con actualización del flujograma:
  - **3.9a** (AUD-13 / D5): edición en `enviada` vuelve al jefe si cambian ítems.
  - **3.9b** (AUD-21 / D6): Pañol como operativo más recepción y montos de todas las plantas, sin la lista completa de usuarios.
  - AUD-19 / D4 queda aceptado: sin tarea.

### Ola 4 · Tipos, performance, privacidad y plantilla multiempresa
- **4.1 · Tipos y build estricto** (AUD-34). Regenerar `database.types.ts`, llevar los 80 errores a 0 (`SicActions.tsx` y `ContractDetail.tsx` primero) y quitar `ignoreBuildErrors` e `ignoreDuringBuilds`.
- **4.2 · Performance** (AUD-35). RPC de esperado por contrato y `createSignedUrls` en lote.
- **4.3 · Privacidad** (AUD-40, AUD-41, AUD-42).
  - Logs de exportación de Contratos, SIC y Roster.
  - Registro de lecturas de legajo y de excepciones con datos de salud (cuando existan).
  - Política de retención y tarea de depuración (por ejemplo, `user_provisioning` > 90 días).
  - Procedimiento de acceso y supresión.
  - URLs firmadas de 5 min.
  - Documento para legales: inscripción de bases (**Ley 25.326**, art. 21), medidas de seguridad (**Res. AAIP 47/2018**, tras la derogación de la Disp. DNPDP 11/2006 por la Res. 332/2020) y transferencia a Brasil y EE. UU. (**Disp. DNPDP 60-E/2016**, cláusulas modelo o consentimiento).
- **4.4 · Plantilla multiempresa** (AUD-43). `NEXT_PUBLIC_COMPANY_NAME` o una tabla `company_settings`, logos y colores por cliente, `REMITO_COMPANY_NAME` configurable, `/presentacion` fuera del template y seeds por cliente.
- **4.5 · Pruebas y lint** (AUD-38). Traer la suite de `pruebas-automaticas` contra Staging, configurar ESLint y borrar los `eslint-disable` muertos.
- **4.6 · Bajos restantes** (AUD-22, AUD-25, AUD-26, AUD-36, AUD-37, AUD-44, AUD-45): una sesión corta por grupo.

---

## 6. Criterio de cierre de la auditoría
- Olas 0 y 1 completas: los ejes Seguridad y Código suben a 7-8; Continuidad pasa a 🟡.
- Ola 2 completa: el sistema se puede reconstruir desde git y se prueba en Staging. Continuidad 7.
- Ola 3 completa: Integridad financiera 7-8.
- Ola 4 completa: Privacidad 7 y plantilla lista para una segunda empresa.

Re-auditoría liviana (fases 0 y 1 en modo diff) al terminar cada ola.
