# Auditoría SICS · Fase 2: integridad transaccional, reglas de negocio y trazabilidad

Fecha: 2026-12-03 · Proyecto Supabase `compras-ser-ind` (producción) · Rama `main` @ f6c5869.
Método: lectura de definiciones en catálogo (`pg_proc`, `pg_trigger`, `pg_constraint`, `information_schema.columns`), conteos agregados de solo lectura para confirmar escenarios, y lectura del front. Sin escrituras, sin RPC, sin transacciones de prueba. Los escenarios de abajo salen del código SQL: **no se ejecutaron**.

---

## 1. Resumen ejecutivo

| Módulo | Estado general | Peor hallazgo |
|---|---|---|
| SIC | Máquina de estados sólida: cada transición bloquea la fila (`FOR UPDATE`) y valida el estado de origen. El doble clic falla limpio | **CRÍTICO**: por "cuenta corriente" se aprueba una compra **sin monto y sin Gerencia**, y el monto se carga después, sin tope y sobrescribible |
| Contratos / USD | Cuotas con UNIQUE por período; tipo de cambio congelado por factura | **ALTO**: un "pago" marca las cuotas como **pagadas sin comparar importes** (hay 1 caso real). Las facturas no tienen idempotencia ni unicidad. Editar una factura pisa todas sus líneas con el neto total |
| Remitos / Pañol | Muy bien: bloqueos, recepción única, lo recibido no supera lo enviado, stock con CHECK ≥ 0 | BAJO: falta UNIQUE de respaldo en `remito_receptions` |
| Personal / Roster | Muy bien: solapamiento validado con bloqueo del empleado; tarifas versionadas con períodos cerrados protegidos | BAJO: sin restricción de exclusión en la base |
| Obras | Importación y re-importación **atómicas** (una sola función, una transacción). Lo que desaparece de Primavera se desactiva, no se borra, y las SIC quedan protegidas por `RESTRICT` | — |
| Trazabilidad | Buenas tablas de eventos por módulo, escritas por RPC | **ALTO**: no hay auditoría por trigger. Admin puede editar o borrar `sic_events` y cambiar `sics` sin dejar rastro, y quien tiene Contratos puede borrar `contract_events`. El historial de montos de la SIC se pisa |

**Tipos numéricos:** no hay `real`, `double precision` ni `float` en la base. Todo es `numeric`. Pero los montos de Contratos, facturas y `sic_finance` son `numeric` **sin escala ni CHECK**, y el front los calcula en `number` de JavaScript sin redondear (§5).

---

## 2. SIC

### 2.1 Máquina de estados (de las RPC; **la base no tiene ninguna restricción de transición**)

| Desde | RPC | Hacia | Quién |
|---|---|---|---|
| — | `create_sic` | `pendiente_aprobacion_jefe` (operativo) · `enviada` (área, Gerencia, Compras, admin) | Cualquier rol salvo Pañol |
| `pendiente_aprobacion_jefe` | `jefe_review_sic` / `review_sic_items` | `enviada` · `rechazada_jefe` · `en_observacion` (+ SIC hija si hay parcial) | Jefe (`area`) de la planta, admin |
| `en_observacion` | `update_sic_details` | `pendiente_aprobacion_jefe` (si el solicitante es operativo o pañol) · `enviada` | Solicitante, admin |
| `pendiente_aprobacion_jefe`, `enviada` | `update_sic_details` | **mismo estado** (edición sin re-aprobación) | Solicitante, admin |
| `enviada` | `compras_review_sic` / `review_sic_items` | `cotizando` · `rechazada_compras` · `en_observacion` | Compras, admin |
| `enviada`, `cotizando` | `classify_sic_direct` | `aprobada` (≤ umbral ARS) · `pendiente_aprobacion_gerencia` (> umbral o USD) | Compras, admin |
| `enviada`, `cotizando` | `classify_sic_current_account` | **`aprobada` siempre, sin monto** | Compras, admin |
| `cotizando` | `submit_quotes` | `pendiente_validacion_tecnica` (carga el monto) | Compras, admin |
| `pendiente_validacion_tecnica` | `technical_review` | `cotizando` (rechazo) · `aprobada` (≤ umbral) · `pendiente_aprobacion_gerencia` | Solicitante, jefe de la planta, admin |
| `pendiente_aprobacion_gerencia` | `gerencia_decision` | `aprobada` · `rechazada_gerencia` | Gerencia, admin |
| `aprobada` (directa o cuenta corriente) | `revert_sic_to_normal` | `cotizando` (borra `sic_finance` si era directa) | Compras, admin |
| `aprobada` | `issue_po` | `orden_emitida` (fija `is_service`) | Compras, admin |
| `aprobada`, `orden_emitida` | `register_shortfall` | mismo · `recibida` (+ SIC hija) | Compras, admin |
| `orden_emitida` | `record_delivery` | mismo (parcial) · `recibida` | Pañol (solo bienes), Compras, admin |
| `recibida` | `close_sic` | `cerrada` (exige factura o monto de cuenta corriente) | Compras, admin |
| cualquiera salvo `cerrada` y `anulada` | `cancel_sic` | `anulada` | Compras o admin; el solicitante solo antes de que Compras la tome |

Los `rechazada_*` son finales: ninguna RPC sale de ellos. **No hay saltos inválidos por RPC.** Pero `sics_admin_write` (política `ALL` para admin) permite cambiar `status` directo **sin evento ni validación** (ver T1).

### 2.2 ¿El creador puede auto-aprobar?
- **Operativo:** no. Pasa por el jefe de su planta.
- **Jefe (`area`):** su SIC salta el paso de jefe (nace `enviada`) y además puede hacer la **validación técnica de su propia SIC** (`technical_review` acepta al solicitante). Si el monto queda bajo el umbral, sale `aprobada` sin otra firma que la de Compras.
- **Gerencia:** puede crear una SIC y aprobarla con `gerencia_decision` (no se controla que el aprobador no sea el solicitante).
- **Compras:** puede crear, aceptar (`compras_review_sic`), cotizar y cargar monto (`submit_quotes`), validar técnicamente como solicitante, emitir la OC, **recibir bienes** (`record_delivery` admite Compras) y cerrar. Con compra directa o cuenta corriente se saltea además cotización y validación técnica. Ver F1 y F2.

### 2.3 `editar_sic_antes_de_compras` (hoy dentro de `update_sic_details`)
- El solicitante (o admin) edita asunto, proyecto, ítem de obra, fecha y **artículos y cantidades** mientras la SIC esté en `en_observacion`, `pendiente_aprobacion_jefe` o **`enviada`**.
- En `en_observacion` la reenvía (al jefe si el solicitante es operativo o pañol; si no, a Compras).
- En `pendiente_aprobacion_jefe` y **`enviada` no cambia el estado**: queda el evento «Editada por el solicitante», pero **el jefe no vuelve a aprobar lo editado** (F6).
- **Después de `enviada`** (Compras la tomó: `cotizando` en adelante), área, operativo y pañol **no pueden** tocar ítems ni cantidades. La única excepción es Pañol con `record_delivery`, que modifica `received_quantity` y admite cantidades negativas (F8).

### 2.4 Confidencialidad de montos por rol

| Rol | `sic_finance` (monto vigente) | Fugas detectadas |
|---|---|---|
| Admin, Compras, Gerencia, módulo `ver-todas-sic` | Ve todo | — |
| Jefe (`area`) | Ve los montos de **toda su planta** (`can_read_sic_finance`) | — (por diseño) |
| Solicitante (operativo, área) | Solo en `pendiente_validacion_tecnica`, más las cotizaciones de ese momento | `sics.final_amount` legado (Fase 0 H2), 2 notas con monto |
| Operativo de la planta (no solicitante) | No | `sics.final_amount` legado, notas con monto |
| Pañol | No | `sics.final_amount` legado y notas de **todas las plantas** (Fase 1 M5) |

Las RPC devuelven la fila `sics` completa, que incluye la columna legada `final_amount`. Hoy es nula salvo en 3 SIC; se resuelve con el DROP pendiente de la Fase 0.

---

## 3. Contratos, facturas de proveedor, cuotas y deuda en USD

**Cómo se calcula la deuda (`get_contract_debt_usd`, INVOKER):**
1. Por cada cuota de contrato no anulado: si está `pagada`, aporta **0**. Si no, aporta `esperado_usd × (1 − pagado_ars / facturado_ars)`.
2. `esperado_usd` (`get_contract_installment_expected_usd`) se calcula **en vivo** con la tarifa vigente a `period_start` y las horas de `contract_usage` de ese período.

**Tipo de cambio:**
- Queda **congelado por comprobante** (`provider_invoices.fx_rate`) y solo se usa para comparar lo facturado en ARS con lo esperado (estado `facturada` o `con_diferencia`).
- La deuda en USD **no usa tipo de cambio**: aplica la proporción ARS pagado / ARS facturado sobre el USD esperado. Las diferencias de cambio entre factura y pago no se reflejan.
- El subtotal en USD de la factura **no se guarda**: solo el neto en ARS y el dólar.

**Recálculo retroactivo:** cargar una tarifa (`add_contract_item_rate`) con `valid_from` en el pasado, o corregir horas (`record_contract_usage`, que hace upsert **sin historial ni evento**), **cambia el esperado y la deuda de períodos ya facturados o pagados**. No hay validación de que el período esté cerrado (F5).

**Concurrencia e idempotencia:**

| RPC | Bloqueo | Unicidad | Resultado ante doble clic |
|---|---|---|---|
| `create_contract` | no | no | 2 contratos |
| `record_provider_invoice` | **no** | **no** (`number` es opcional y no hay UNIQUE) | 2 comprobantes; las cuotas se recalculan sumando ambos |
| `update_provider_invoice`, `void_provider_invoice`, `accept_installment_difference`, `renew_contract`, `update_contract`, `void_contract` | sí (`FOR UPDATE` sobre el registro) | — | El segundo falla o es inocuo |
| Cuotas | — | `UNIQUE(contract_id, period_start)` | No se duplican |
| `record_contract_usage` | — | `UNIQUE(item_id, period_start)` (upsert) | Pisa |

Hoy hay 2 grupos de comprobantes "repetidos" (proveedor, tipo, número), pero son facturas y pagos **sin número**, con importes distintos. No son doble clic; muestran que no hay clave natural.

---

## 4. Remitos / Pañol, Personal / Roster y Obras

**Remitos** (`remito_confirm_dispatch`, `remito_receive_dispatch`, `remito_cancel_*`, `remito_adjust_stock`):
- Bloqueo del despacho y de cada ítem.
- Stock con `CHECK (stock >= 0)` y validación previa.
- Recepción única: chequeo bajo bloqueo de que no exista recepción.
- Cada línea recibida entre 0 y lo enviado, con estado `con_diferencias` si no coincide.
- Las anulaciones devuelven stock y dejan evento; las recepciones no se pueden anular.

**No hay recepciones huérfanas ni duplicadas posibles por RPC.** Remitos no se vincula con la SIC: son despachos de depósito a obra, no recepción de compras. La recepción de compras es `record_delivery`, que **recorta en silencio** lo recibido de más (no deja rastro de sobre-entrega).

**Roster:**
- `roster_insert_assignment` y `roster_update_assignment` validan solapamiento de asignaciones de la misma persona, bajo `FOR UPDATE` del empleado (serializa).
- `roster_change_assignment` y `roster_assign_crew` pasan por `roster_insert_assignment`.
- Tarifas (`roster_save_rate`): cierran la vigente con `valid_to = desde − 1`, rechazan fechas anteriores o iguales a la vigente y rechazan tocar períodos cerrados. Solo se puede borrar la última tarifa, y no si rige en un período cerrado. Todo deja `roster_events` con valores anterior y nuevo.
- **El historial de tarifas está protegido.** Falta una restricción de exclusión en la base como respaldo, y las excepciones (vacaciones, licencias) no validan solaparse entre sí (F12).

**Obras:**
- `obra_import` y `obra_reimport` son una sola función PL/pgSQL. Si falla la fila 500, **se revierte todo**: no queda una obra a medio cargar.
- La re-importación empareja por `(kind, external_id)`. Actualiza plazos, nombres y padres con evento en `project_node_changes`. **Desactiva** (no borra) lo que ya no viene y recalcula rutas.
- Las SIC vinculadas quedan apuntando al nodo desactivado (FK `RESTRICT`) y no se pueden asignar nuevas SIC a nodos inactivos.
- `obra_plan_delete` se niega si hay SIC clasificadas.
- Riesgo menor: si en Primavera un nodo cambia de tipo (wbs ↔ actividad), se crea uno nuevo y el viejo queda inactivo con sus SIC.

---

## 5. Columnas financieras y numéricas

**No hay columnas `real`, `double precision` ni `float`.** Faltan escala y CHECK en las siguientes:

| Tabla.columna | Tipo | CHECK | Riesgo |
|---|---|---|---|
| `sic_finance.final_amount`, `approved_amount` | numeric (sin escala) | **ninguno** | `set_sic_current_account_amount` acepta 0; un admin por UPDATE directo, cualquier valor |
| `sics.final_amount`, `estimated_amount` | numeric | ninguno | Legado (Fase 0) |
| `provider_invoices.net_amount`, `vat_amount`, `total_amount`, `fx_rate` | numeric | **ninguno** | Neto o total negativos en una factura; `fx_rate` solo validado > 0 en la RPC |
| `provider_invoice_lines.net_amount` | numeric | ninguno | Negativos (nota de crédito) válidos por diseño, sin control de signo por tipo |
| `contract_item_rates.monthly_rate_usd`, `included_hours`, `overage_rate_usd` | numeric | **ninguno** | Tarifa negativa o cero aceptada por `create_contract` y `add_contract_item_rate` |
| `contract_usage.hours`, `manual_expected_usd` | numeric | ninguno | Horas negativas restan del esperado |
| `contract_installments.difference_accepted_amount` | numeric | ninguno | `accept_installment_difference` no valida `p_amount` |
| `contracts.notice_days`, `renewal_months` | integer | ninguno | Negativos aceptados |
| `sic_items.received_quantity` | numeric | **sin `>= 0`**: el CHECK compuesto `received + cancelled <= quantity` lo permite | Pañol puede dejarla negativa (F8) |
| `remito_*` (qty, stock), `roster_*` (horas, tarifas, %) | numeric(14,2) / (5,2) con CHECK | sí | Bien resuelto |

**TypeScript:** `components/ContractDetail.tsx:1371-1373` y `:1500-1502` calculan `netArs = subtotalUsd × fxRate` y `vatArs = netArs × pct/100` con `number` de JS. Mandan el resultado **sin redondear** a columnas `numeric` sin escala. Hoy los 14 comprobantes tienen 0 decimales, así que el riesgo es latente: aparecerá con el primer subtotal o dólar con centavos. La tolerancia de ±1 en la RPC lo tapa en vez de detectarlo.

---

## 6. Borrado físico y pista de auditoría

**Borrado físico posible hoy:**

| Objeto | ¿Se puede borrar? | Quién | Efecto |
|---|---|---|---|
| SIC (cualquier estado, incluida aprobada o cerrada) | **Sí**, por `sics_admin_write` | Admin, por API | Cascada sobre `sic_items`, `sic_events`, `sic_files`, `sic_finance` y `notification_reads`; los objetos de Storage quedan huérfanos. Lo bloquea solo un contrato vinculado (`contracts.sic_id`) |
| Contrato sin comprobantes ni documentos (aun anulado) | **Sí**, por la política `contracts_staff_all` (Fase 1 A3) | Quien tenga el módulo Contratos | Cascada sobre ítems, tarifas, cuotas, uso y **`contract_events`**. El trigger `guard_voided_contracts` es solo `BEFORE UPDATE` |
| Contrato con comprobantes o documentos | No | — | FK `NO ACTION` desde `provider_invoice_lines` y `contract_documents` |
| Proveedor con SIC, contratos o comprobantes | No | — | FK `NO ACTION` |
| Proveedor solo con comentarios o archivos | Sí | Módulo Proveedores | Cascada sobre comentarios, archivos y categorías |
| Remitos, egresos, empleados, asignaciones de roster | No (no hay política de DELETE) | — | Solo baja lógica (anulado, baja, `valid_to`) |
| Proyecto con SIC | No | — | `sics.project_id` `NO ACTION` y `project_node_id` `RESTRICT` |

**Pista de auditoría:**
- **No existe una tabla de auditoría genérica ni triggers de auditoría.** El rastro lo escriben las RPC en tablas por módulo:
  - `sic_events`: actor, momento, estado anterior y nuevo, nota.
  - `contract_events`: valor anterior y nuevo en jsonb.
  - `roster_events`, `employee_events`, `remito_events`, `cal_events`, `project_node_changes`.
  - `user_management_log`.
- Las de Roster, Personal, Remitos, Calidad, Obras y `user_management_log` **solo tienen política SELECT**, así que nadie las adultera por API. Bien.
- **`sic_events`**: la política `sic_events_admin_write` (`ALL`) deja a un admin **editar o borrar** el historial.
- **`contract_events`**: la política `contract_events_staff_all` (`ALL`) deja a **quien tenga el módulo Contratos** editarlo o borrarlo.
- Las escrituras directas del admin (`sics`, `sic_items`, `sic_finance`, `profiles` incluido el rol y "Ver como", `app_settings` incluido el **umbral de Gerencia**) **no dejan ningún rastro**.
- `sic_finance` no guarda historial: cada `submit_quotes`, `classify_sic_direct` o `set_sic_current_account_amount` pisa el monto. Como las notas ya no llevan montos (por confidencialidad), **el monto anterior se pierde**. Solo `register_shortfall` guarda `approved_amount`.

---

## 7. Hallazgos priorizados

### CRÍTICO

**F1 · La cuenta corriente aprueba sin monto y sin Gerencia; el monto se carga después, sin tope y sin historial**
- *Dónde:* `public.classify_sic_current_account`, `public.set_sic_current_account_amount`, `public.close_sic`.
- *Escenario:*
  1. Un usuario de Compras clasifica una SIC `enviada` o `cotizando` como cuenta corriente con un proveedor habilitado. Pasa directo a `aprobada`, **sin monto y sin evaluar el umbral de Gerencia** (también en USD).
  2. Emite la OC (`issue_po`), puede marcarla como servicio para recibirla él mismo (`record_delivery`) y carga el monto con `set_sic_current_account_amount`, **cualquier valor y cuantas veces quiera**, en `orden_emitida` o `recibida`.
  3. Cierra (`close_sic` solo exige que haya monto).

  Una sola persona compra por cualquier importe sin segunda firma, y el monto final puede cambiarse sin dejar el valor anterior.
- *Solución:*
  - Exigir monto estimado al clasificar y aplicar el mismo umbral que en `classify_sic_direct` (o `pendiente_aprobacion_gerencia` siempre en USD).
  - En `set_sic_current_account_amount`, si el monto supera lo aprobado o el umbral, volver a Gerencia.
  - Guardar historial de montos (F4).
  - Si la cuenta corriente sin tope es política de la empresa, dejarlo documentado y con un tope en `app_settings`.

### ALTO

**F2 · Segregación de funciones: Compras puede completar el ciclo sola**
- *Dónde:* `create_sic` + `compras_review_sic` + `submit_quotes` + `technical_review` (acepta al solicitante) + `issue_po` + `record_delivery` (acepta Compras para bienes) + `close_sic`; y `classify_sic_direct` (saltea cotización y validación técnica). `gerencia_decision` no impide que Gerencia apruebe su propia SIC.
- *Escenario:* bajo el umbral, una SIC creada por Compras se aprueba, se ordena, se recibe y se cierra con un único usuario.
- *Solución:* en `technical_review`, `gerencia_decision` y `record_delivery`, exigir que el actor no sea el solicitante (`v_sic.requester_id <> auth.uid()`) salvo admin. Para bienes, que reciba Pañol y no Compras, o al menos registrarlo como excepción.

**F3 · Un "pago" marca las cuotas como pagadas sin comparar importes**
- *Dónde:* `public.record_provider_invoice` (rama `p_kind = 'pago'`), `public.get_contract_debt_usd`.
- *Escenario:* se registra un pago menor que la factura y todas las cuotas referidas pasan a `pagada`. La deuda en USD de esas cuotas queda en **0**. **Hay 1 caso real**: un pago vigente menor que su factura, con la cuota en `pagada` (puede ser un neto de retenciones, pero el sistema no lo distingue). Tampoco se valida que la factura pagada sea del mismo proveedor, de tipo `factura` y `vigente`, ni que las líneas del pago coincidan con las de la factura.
- *Solución:* marcar `pagada` solo si `sum(pagos vigentes) >= total_factura − tolerancia` (con retenciones como concepto aparte). Validar proveedor, tipo y estado de `p_paid_invoice_id`, y derivar las líneas del pago de las de la factura en vez de recibirlas del cliente.

**F4 · Pista de auditoría adulterable y sin historial de montos**
- *Dónde:* políticas `sic_events_admin_write`, `sics_admin_write`, `sic_finance_admin_write`, `app_settings_admin_write`, `contract_events_staff_all`; tabla `sic_finance`.
- *Escenario:*
  - Un admin cambia `sics.status` o `sic_finance.final_amount` o el umbral de Gerencia por API y borra el evento: no queda rastro.
  - Quien tenga Contratos borra `contract_events`.
  - Compras recotiza y el monto anterior desaparece.
- *Solución:*
  - Quitar `UPDATE`/`DELETE` de las tablas de eventos para todos (append-only; correcciones como evento nuevo).
  - Agregar triggers de auditoría `AFTER INSERT/UPDATE/DELETE` sobre `sics`, `sic_items`, `sic_finance`, `profiles`, `app_settings`, `contracts`, `provider_invoices` y `contract_installments`, que escriban en una tabla `audit_log` (actor `auth.uid()`, `now()`, `to_jsonb(old)`, `to_jsonb(new)`) sin políticas de escritura.
  - Ver también Fase 1 A3.

**F5 · Facturas sin idempotencia ni clave natural; editar una factura pisa todas sus líneas**
- *Dónde:* `public.record_provider_invoice`, `public.update_provider_invoice`, `public.create_contract`.
- *Escenario:*
  - Doble clic en "Registrar factura" crea dos comprobantes; lo facturado del período se duplica y la cuota pasa a `con_diferencia`.
  - `update_provider_invoice` hace `update provider_invoice_lines set net_amount = <neto total> where invoice_id = …`: en una factura con **N líneas** (varios períodos o equipos), lo facturado se multiplica por N. Hoy no hay facturas multi-línea (el front crea una línea), así que es latente.
- *Solución:*
  - `UNIQUE (provider_id, kind, number)` con `number` obligatorio para facturas y notas de crédito.
  - Clave de idempotencia generada por el cliente (`client_request_id` UNIQUE).
  - En la edición, prorratear o recibir las líneas, no asignar el total a cada una.

### MEDIO

**F6 · Edición después de la aprobación del jefe** (`update_sic_details` en `enviada`): el solicitante cambia artículos y cantidades ya aprobados sin re-aprobación. Volver a `pendiente_aprobacion_jefe` si cambian ítems o cantidades y el solicitante es operativo. Decisión de negocio (Fase 1 M4).

**F7 · Deuda en USD recalculable hacia atrás y sin efecto del tipo de cambio**
- `add_contract_item_rate` acepta `valid_from` en períodos ya facturados o pagados.
- `record_contract_usage` pisa horas sin evento.
- La deuda se calcula en vivo, sin diferencia de cambio, y no se guarda el subtotal USD.

*Solución:* rechazar tarifas o usos en períodos con comprobantes vigentes (o exigir motivo y evento). Persistir `expected_usd` y `subtotal_usd` al facturar. Calcular la deuda contra esos valores congelados.

**F8 · Recepción de compras sin control de signo ni idempotencia**
- `record_delivery` acepta `quantity_received` negativo, y el CHECK de `sic_items` no impide `received_quantity < 0`.
- Doble clic en una recepción parcial la suma dos veces (con tope en lo pedido).
- La sobre-entrega se recorta sin dejar rastro.

*Solución:* `CHECK (received_quantity >= 0)`, validar que lo recibido sea ≥ 0 en la RPC, registrar cada recepción en una tabla `sic_receipts` (con clave de idempotencia) y dejar un evento cuando se recibe de más.

**F9 · Montos sin CHECK ni escala y aritmética en float en el front** (tabla §5; `components/ContractDetail.tsx:1371-1373`, `:1500-1502`).
- *Solución:* `numeric(14,2)` y `numeric(12,4)` para el dólar, `CHECK (> 0)` o `(>= 0)` según el caso, redondear en la RPC (`round(x, 2)`) y mandar strings decimales desde el front.

**F10 · Condición de carrera al recalcular cuotas:** `record_provider_invoice` no bloquea las cuotas del período. Dos comprobantes simultáneos del mismo período pueden no verse entre sí y dejar `facturada` cuando la suma excede. *Solución:* `select … from contract_installments where … for update` antes de recalcular.

**F11 · Borrado físico:** admin puede borrar SIC con todo su historial; quien tenga Contratos puede borrar contratos sin comprobantes (aun anulados) con sus eventos. *Solución:* política de DELETE solo para un rol técnico, o ninguna. Trigger `BEFORE DELETE` que lo impida si hay eventos o el estado no es borrador. Baja lógica en su lugar.

### BAJO

| # | Dónde | Hallazgo | Solución |
|---|---|---|---|
| F12 | `roster_assignments`, `roster_exceptions` | Sin restricción de exclusión en la base (las RPC sí validan); excepciones superpuestas permitidas | `EXCLUDE USING gist (employee_id with =, daterange(valid_from, valid_to, '[]') with &&)` (requiere `btree_gist`) |
| F13 | `remito_receptions` | Sin `UNIQUE (dispatch_id)` de respaldo (la RPC ya lo garantiza con bloqueo) | Agregar el UNIQUE |
| F14 | `void_provider_invoice` | Anular una factura con pagos vigentes no los anula ni avisa; anular un pago lleva `pagada` a `facturada` aunque antes estuviera `diferencia_aceptada` | Validar pagos vigentes; restaurar el estado previo desde el evento |
| F15 | `accept_installment_difference` | `p_amount` sin validar (puede ser nulo o negativo) | Validar no nulo y ≥ 0 |
| F16 | Cambios directos de admin en `profiles` (rol, "Ver como") | No pasan por `user_management_log` | Cubierto por el trigger de auditoría de F4 |
| F17 | `obra_reimport` | Si un nodo cambia de tipo en Primavera, queda como nodo nuevo y las SIC siguen en el viejo inactivo | Avisar en el resumen de la re-importación las SIC afectadas |

---

## 8. Orden sugerido (sin ejecutar)
1. **F1 y F2** (decisión de negocio sobre topes y doble firma) y **F3** (criterio de "pagada").
2. **F4**: tablas de eventos append-only, trigger de auditoría y historial de montos.
3. **F5 y F9**: unicidad e idempotencia de comprobantes, escala y CHECK de montos, redondeo.
4. Resto de MEDIO y BAJO.

Cada cambio de RPC o constraint se tiene que probar en transacción reversible con usuarios simulados antes de aplicarlo (regla del proyecto). Cambios de estados, roles o tope de Gerencia implican actualizar el flujograma.
