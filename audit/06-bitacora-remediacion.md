# Auditoría SICS · Bitácora de remediación

Inicio: 2026-12-03 · Base: `main` @ `522164b` · Plan maestro: `audit/05-dictamen-y-roadmap-epcc.md`.
Método: una tarea de `audit/05` por ciclo EPCC (*Explorar → Plan → OK de Lisandro → Código → verificación → OK → Commit*). Esta bitácora se actualiza al cerrar cada tarea, antes de pasar a la siguiente. Si una verificación falla dos veces, se para y se anota en **Incidencias**.

---

## 1. Compuertas

| Compuerta | Regla | Estado | Qué falta para abrirla |
|---|---|---|---|
| **A** | Ninguna migración que quite permisos, borre o modifique datos | **Cerrada** | 0.1 (plan Pro, diferida al final por decisión de Lisandro) **y** 0.2 (primer respaldo externo verificado: `pg_dump` + 57 archivos de Storage) |
| **B** | Cómo se prueba el SQL | **Vigente** | Hasta 2.3: `BEGIN…ROLLBACK` con usuarios simulados de cada rol. Desde 2.3: solo en Staging |
| **C** | `drop_montos_de_sics` y `limpiar_notas_con_monto` | **Cerrada** | 2.2, 2.3 y un respaldo fresco |

---

## 2. Decisiones tomadas durante la remediación

| Fecha | Decisión | Efecto |
|---|---|---|
| 2026-12-03 | **0.1 (plan Pro) queda para el final.** Cuando se haga: organización nueva **`miconect`** en Pro y transferir solo `compras-ser-ind` | La org actual `portal-minero-mvp` tiene 2 proyectos: pasarla a Pro pagaría los dos. La transferencia de Free a Pro no tiene corte y conserva ref y claves (Vercel no cambia) |
| 2026-12-03 | **La compuerta A sigue exigiendo Pro + respaldo** (no alcanza con el respaldo manual) | Quedan bloqueadas las tareas con migraciones que quitan permisos o tocan datos. A corregir más adelante |
| 2026-12-03 | **Dónde va Staging (2.3): se decide al llegar** | El Free ya tiene 2 proyectos activos: no hay cupo para un tercero sin pausar uno, usar Supabase local o pasar a Pro |

Decisiones de negocio D1–D7: ver `audit/05` §2.1 (no se vuelven a preguntar).

---

## 3. Línea de base (verificada el 2026-12-03, solo lectura)

| Punto | Valor | Cómo |
|---|---|---|
| Organización Supabase | `portal-minero-mvp`, **plan free** | `get_organization` |
| Proyectos en la organización | 2: `compras-ser-ind` (sa-east-1) y `portal-minero-mvp` (ca-central-1), ambos `ACTIVE_HEALTHY` | `list_projects` |
| Migraciones registradas | 80 | `count(*)` en `supabase_migrations.schema_migrations` |
| Objetos en Storage | 57 | `count(*)` en `storage.objects` |
| Perfiles con "Ver como" (`acting_as_role`) | 1 | SQL |
| Perfiles inactivos | 0 | SQL |
| `sics.final_amount` | Existe | `information_schema.columns` |
| Previews READY en Vercel | 4, públicos: `modulo-inicio` (`f6c5869`), `modulo-calidad` (`43b5b45`), `modulo-remitos` (`5b5780f`, fase 2) y `modulo-remitos` (`ecda4a1`, fase 1) | `list_deployments target=preview` |
| Errores de `tsc` | 80 (según `audit/03`; se vuelve a medir en la primera tarea con código) | `npx tsc --noEmit \| grep -c "error TS"` |

---

## 4. Tareas

Estados: *Pendiente* · *En curso* · *Hecha* · *Hecha (falta push)* · *Diferida* · *Bloqueada (A/C)* · *Aceptada*.

| Tarea | AUD | Estado | Commit | Migración / versión | Verificación | Pendientes |
|---|---|---|---|---|---|---|
| 0.1 · Plan Pro y organización propia | AUD-01 | **Diferida (al final)** | — | — | `get_organization` → `plan: pro`; backups diarios en el panel | Org nueva `miconect` en Pro y transferir `compras-ser-ind` |
| 0.2 · Primer respaldo externo completo | AUD-01 | **En pausa** (2026-12-04) | — | — | Esperado: `pg_restore --list` con TABLE DATA de public (67 tablas), auth, storage y supabase_migrations; Storage 57 archivos (sic-files 39, contract-files 15, remito-files 3); archivo cifrado fuera de la Mac | Hecho: herramientas instaladas (`postgresql@17`, `awscli`, `age`) y carpeta `~/respaldos-sics/2026-12-04` (vacía). Falta: resetear la contraseña de la base (ver Incidencias) y correr los dumps y el `aws s3 sync` |
| 0.3 · Proteger previews en Vercel | AUD-03 | Pendiente | — | — | `get_project` → `ssoProtection`; previews borrados o protegidos | — |
| 0.4 · Revisar Supabase Auth en el panel | AUD-04 | Pendiente | — | — | Anexo A de esta bitácora | Time-box e inactividad de sesión necesitan Pro |
| 0.5 · Limpiar "Ver como" | AUD-23 | Pendiente | — | — | 0 perfiles con `acting_as_role` | — |
| 0.6 · Reglas temporales para el equipo | — | Pendiente | — | — | — | — |
| 0.7 · Versionar la auditoría | — | Hecha (falta push) | `e6633b6` | — | `git log -1 --stat`: 7 archivos de `audit/`, nada más | Push desde GitHub Desktop; confirmar antes que el repo sea privado |
| 1.1 · `my_role()` exige `active` | AUD-14 | Bloqueada (A) | — | — | — | — |
| 1.2 · Revocar `anon`, default privileges, triggers y TRUNCATE | AUD-18 | Bloqueada (A) | — | — | — | — |
| 1.3 · SELECT-only en 10 tablas | AUD-16a | Bloqueada (A) | — | — | — | — |
| 1.4 · `next@14.2.35` | AUD-29 | Pendiente | — | — | — | — |
| 1.5 · Eliminar `x-profile` y usar `React.cache()` | AUD-31 | Pendiente | — | — | — | — |
| 1.6 · Cabeceras HTTP | AUD-32 | Pendiente | — | — | — | — |
| 1.7 · Sanear `reference_link` | AUD-30 | Pendiente (front) · Bloqueada (A) en pasos 1–3 | — | — | — | Pasos 1–3 (datos, CHECK, RPC) esperan la compuerta A |
| 2.1 · Resguardar y commitear `~/sics-base-wt` | AUD-02 | Pendiente | — | — | — | — |
| 2.2 · Conciliar las 80 migraciones en `main` | AUD-02, AUD-20, AUD-24 | Pendiente | — | — | — | El diff de esquema contra Staging depende de 2.3 |
| 2.2b · Corregir la skill `migracion-sql` | AUD-02 | Pendiente | — | — | La próxima migración queda con la misma versión en el repo y en la base | Hoy el paso 2 elige el timestamp antes de aplicar; pasa a: aplicar → leer la versión real con `list_migrations` → renombrar el archivo |
| 2.3 · Staging operativo | AUD-03 | Pendiente | — | — | — | Decidir dónde va (sin cupo Free) |
| 2.4 · `drop_montos_de_sics` + `limpiar_notas_con_monto` | AUD-17 | Bloqueada (A y C) | — | — | — | — |
| 2.5 · Arreglo integral de `sic-files` | AUD-15, AUD-28, AUD-46 (D7) | Bloqueada (A) | — | — | — | — |
| 2.6 · Errores visibles | AUD-33 | Pendiente | — | — | — | — |
| 3.1 · Historial de montos de la SIC | AUD-05 (D1) | Pendiente | — | — | — | Se evalúa la compuerta A en su plan |
| 3.2 · Circuito abreviado por rol del solicitante | AUD-06 (D2) | Bloqueada (A) | — | — | — | Actualizar flujograma |
| 3.3 · Facturas: unicidad parcial e idempotencia | AUD-08 | Bloqueada (A) | — | — | — | — |
| 3.4 · Pagos, retenciones y deuda USD | AUD-07, AUD-10 (D3) | Bloqueada (A) | — | — | — | — |
| 3.5 · Montos con escala y CHECK | AUD-11 | Bloqueada (A) | — | — | — | — |
| 3.6 · RPCs de Proveedores y documentos de contrato | AUD-16b, AUD-27 | Bloqueada (A) | — | — | — | — |
| 3.7 · Auditoría inmutable | AUD-09 | Bloqueada (A) | — | — | — | — |
| 3.8 · Recepción robusta | AUD-12 | Bloqueada (A) | — | — | — | — |
| 3.9a · Edición en `enviada` vuelve al jefe | AUD-13 (D5) | Bloqueada (A) | — | — | — | Actualizar flujograma |
| 3.9b · Pañol como operativo + recepción y montos | AUD-21 (D6) | Bloqueada (A) | — | — | — | Confirmar "desde `orden_emitida`"; actualizar flujograma |
| 4.1 · Tipos y build estricto | AUD-34 | Pendiente | — | — | — | — |
| 4.2 · Performance | AUD-35 | Pendiente | — | — | — | — |
| 4.3 · Privacidad | AUD-40, AUD-41, AUD-42 | Pendiente | — | — | — | — |
| 4.4 · Plantilla multiempresa | AUD-43 | Pendiente | — | — | — | — |
| 4.5 · Pruebas y lint | AUD-38 | Pendiente | — | — | — | — |
| 4.6 · Bajos restantes | AUD-22, AUD-25, AUD-26, AUD-36, AUD-37, AUD-44, AUD-45 | Pendiente | — | — | — | — |

Las tareas marcadas *Bloqueada (A)* se vuelven a evaluar en su propio plan: si una resulta puramente aditiva (no quita permisos ni toca datos), se propone como ejecutable.

---

## 5. AUD aceptados por la Dirección o sin acción

| AUD | Decisión | Qué se hace |
|---|---|---|
| AUD-05 | D1: la cuenta corriente sigue **sin tope** (política de la empresa) | Riesgo aceptado. Solo historial de montos (tarea 3.1) |
| AUD-06 | D2: circuito abreviado para SIC creadas por Compras o Gerencia; no se restringe que Compras reciba | Riesgo de segregación aceptado. Evento «Circuito abreviado» (tarea 3.2) |
| AUD-19 | D4: tarifas y cierres de Roster los maneja quien tiene el módulo Roster | Aceptado, sin tarea. Se documenta que `roster_require_rates` y `roster_require_write` son equivalentes a propósito |
| AUD-39 | Clave publishable en el historial (pública por diseño) | Sin acción |

---

## 6. Dudas abiertas

- **D6 (tarea 3.9b):** "Pañol ve las SIC después de enviadas" se tomó como **desde `orden_emitida`** (`orden_emitida`, `recibida`, `cerrada`, solo bienes). Confirmarlo en el plan de 3.9b.

---

## Anexo A · Configuración de Supabase Auth (tarea 0.4)

Se completa con lo que informe Lisandro desde el panel (el MCP no lo expone).

| Punto | Valor final | Fecha |
|---|---|---|
| Proveedores habilitados | — | — |
| Email: estado / "Confirm email" | — | — |
| Site URL | — | — |
| Redirect URLs | — | — |
| Time-box de sesión | — (necesita Pro) | — |
| Timeout de inactividad | — (necesita Pro) | — |
| Leaked Password Protection | — | — |

---

## Incidencias

| Fecha | Tarea | Qué falló | Qué se hizo |
|---|---|---|---|
| 2026-12-04 | 0.2 | `pg_dump`/`psql` por Session pooler (`aws-0-sa-east-1`, usuario `postgres.tzwduipcmtulcutijjxc`) rechazados dos veces con `password authentication failed`: una con la cadena completa y otra con solo la contraseña. El pooler encuentra el proyecto, así que la contraseña no es la vigente | Se frena la tarea. Propuesta: Lisandro resetea la contraseña de la base (solo letras y números) en *Project Settings → Database*. No afecta a la app: el código solo usa `NEXT_PUBLIC_SUPABASE_URL` y la clave pública |
