# Auditoría SICS · Fase 3: código Next.js, dependencias y repositorio

Fecha: 2026-12-03 · Rama `main` @ f6c5869 (working tree limpio salvo `audit/`).
Método: lectura de código y configuración, `git log` y búsqueda por patrones en el historial completo (solo conteos y rutas, sin imprimir valores), y `npx tsc --noEmit`. Además, dos conteos de solo lectura en la base para confirmar un escenario. No se modificó código, no se instaló nada y no se leyó `.env.local`.

---

## 1. Resumen ejecutivo

| Área | Estado |
|---|---|
| Sesión SSR | Bien: el middleware usa `auth.getUser()` en cada request; **no hay ningún `getSession()`** en el código |
| Autorización de rutas | Bien: las 31 páginas de `app/(app)` validan rol o módulo en el Server Component (`getCurrentProfile` + `hasModule`, o `requireRemitos`). La base vuelve a validar todo (Fase 1) |
| Callback OAuth | Sin *open redirect*: no hay parámetro `next`/`redirectTo` y el destino es fijo (`/inicio`) |
| Dependencias | **`next` 14.2.15 con CVEs públicos** (incluido el bypass de middleware CVE-2025-29927, corregido en 14.2.25) y rama 14 fuera de soporte. **`xlsx` 0.18.5 con 2 CVEs** sin versión corregida en npm, pero **no alcanzables**: el código solo escribe Excel |
| Datos al navegador | Bien: los Server Components pasan campos puntuales a los componentes cliente; ningún rol recibe columnas que no le correspondan |
| XSS | **1 sumidero**: `reference_link` (lo escribe el solicitante) se renderiza en `href` sin validar el esquema |
| Secretos | Bien: nunca se commiteó un `.env`; no hay JWT, `service_role` ni claves privadas en el historial. Solo apareció la clave **publishable** (pública por diseño) en un commit de septiembre, ya quitada |
| Deuda técnica | 80 errores de `tsc` (2 archivos concentran 70) ocultos por `ignoreBuildErrors`; 2 llamadas que muestran éxito aunque fallen; N+1 en el detalle de contrato; sin cabeceras de seguridad |

**No hay hallazgos CRÍTICOS.** Hay **2 ALTOS**: actualizar `next` y validar `reference_link`.

---

## 2. Inventario de dependencias (`package.json` + `package-lock.json`)

| Paquete | Declarado | Instalado | Estado |
|---|---|---|---|
| `next` | `14.2.15` (fijo) | 14.2.15 | **Vulnerable** (ver abajo). La última de la rama 14 es **14.2.35**; la rama 14 salió de soporte |
| `xlsx` (SheetJS, npm) | `^0.18.5` | 0.18.5 | **CVE-2023-30533** (prototype pollution, corregido en 0.19.3) y **CVE-2024-22363** (ReDoS, corregido en 0.20.2). Ninguna versión corregida está publicada en npm; SheetJS las distribuye solo por su CDN. **Ambos CVE afectan la lectura** (`XLSX.read`), y el código solo usa `json_to_sheet` / `writeFile` (`lib/exportContracts.ts:2`, `lib/exportEmployees.ts:1`, `lib/csv.ts:3`, `lib/importPrimavera.ts:3`) |
| `@supabase/ssr` | `^0.12.7` | 0.12.7 | Sin advertencias conocidas |
| `@supabase/supabase-js` / `auth-js` | `^2.45.4` | 2.116.0 | Sin advertencias conocidas |
| `react` / `react-dom` | `^18.3.1` | 18.3.1 | Las CVE de Server Components de diciembre de 2025 (React2Shell) afectan React 19; con React 18 no aplica la RCE, pero sí el DoS (CVE-2025-55184), que se corrige con Next |
| `sonner` | `^2.0.8` | 2.0.8 | — |
| Dev (`typescript`, `tailwindcss`, `postcss`, `autoprefixer`, `@types/*`) | | | No llegan a producción |

**CVEs de Next.js que afectan a 14.2.15** (corregidos en la versión indicada):
- **CVE-2025-29927** (bypass de autorización del middleware con la cabecera `x-middleware-subrequest`), corregido en **14.2.25**. Según Vercel, los deploys alojados en Vercel no eran explotables; en `next start` propio sí. Combinado con el patrón `x-profile` (§3, H3), es el más relevante.
- CVE-2025-32421 (envenenamiento de caché por carrera), en 14.2.24.
- CVE-2024-56332 (DoS con Server Actions), en 14.2.21.
- Optimizador de imágenes y redirecciones del middleware (CVE-2025-55173, CVE-2025-57752, CVE-2025-57822), en 14.2.31 y 14.2.32.
- **CVE-2025-55184 / CVE-2025-55183** (DoS y exposición de código fuente en Server Components, diciembre de 2025), en **14.2.35**.

Hay además un SSRF de 2026 para Next 13/14 autoalojado (CVE-2026-44578) que **no pude confirmar** en fuentes oficiales; queda para verificar.

---

## 3. Sesión SSR, middleware y autorización de rutas

**Middleware (`middleware.ts`):**
- Revalida el usuario con `supabase.auth.getUser()` en cada request.
- Manda a `/login` si no hay usuario y a `/pendiente` si el perfil no tiene rol o está inactivo.
- Bloquea `/admin` si el rol efectivo no es admin, y las rutas de módulo con `hasModule` (`lib/modules.ts`).
- El matcher excluye solo los estáticos.

**Perfil por cabecera (`middleware.ts:107-113`, `lib/auth.ts:8-15`):** el middleware serializa el perfil en la cabecera de request `x-profile` y `getCurrentProfile()` **confía en esa cabecera si viene**, sin revalidarla.
- En el flujo normal, el middleware la sobrescribe siempre que hay perfil.
- Llega sin pisar a `/login`, `/auth/callback` y `/pendiente` (sin perfil), pero ninguna de esas páginas llama a `getCurrentProfile`.
- El riesgo aparece si el middleware se saltea (CVE-2025-29927 en 14.2.15): un cliente podría mandar su propio `x-profile` con `role: "admin"` y las páginas renderizarían la interfaz de admin.
- Las consultas igual pasan por la RLS con la cookie real, y **no hay `service_role` en el código**, así que la base no entrega datos de más. La exposición se limita a la UI y a lo que se calcule en el servidor a partir de ese perfil.

**Páginas:**
- Las 31 páginas bajo `app/(app)` son Server Components.
- 26 llaman a `getCurrentProfile()` y validan rol o módulo con `redirect`/`notFound` antes de consultar.
- Las 5 de Remitos y la de impresión usan `requireRemitos()` (`lib/remitosServer.ts`).
- No hay barreras delegadas a componentes `"use client"`.
- `/presentacion` solo exige sesión con rol (por diseño; uso personal).

**Callback OAuth (`app/auth/callback/route.ts`):**
- Intercambia el código y redirige siempre a `${origin}/inicio`; en error, a `/login?error=…`.
- **Sin open redirect.** El mensaje de error no se renderiza: la página de login solo lee `motivo`.
- `origin` sale de `request.url` (host de la request): en Vercel es el dominio del deploy.
- El `redirectTo` del login (`app/login/page.tsx:27`) usa `window.location.origin`.
- Falta confirmar en Supabase Auth la lista de *Redirect URLs* permitidas (Fase 4).

**Cierre por inactividad (`middleware.ts:12-55`):** se basa en una cookie no httpOnly que el propio cliente renueva. Es una comodidad de interfaz, no un control de seguridad: la vida real de la sesión la gobiernan el JWT y el refresh token de Supabase.

---

## 4. Datos enviados al navegador, XSS e importación de archivos

**Serialización RSC:**
- `select("*")` aparece en ~45 consultas de servidor, casi todas dentro del módulo que ya autoriza la RLS (Roster, Contratos, Personal, Proveedores, admin).
- Lo que cruza a componentes cliente está acotado:
  - `app/(app)/sic/[id]/page.tsx:322-345` arma props campo por campo; la columna legada `sics.final_amount` **no** llega al navegador.
  - Los montos salen de `sic_finance` solo si `can_read_sic_finance` lo permite.
  - `usuarios/page.tsx` (Gerencia) y `admin/usuarios` mandan `profiles` y `user_provisioning` completos (emails, módulos) a `UsersTable`, coherente con quien administra usuarios.
  - `personal/[id]` manda la ficha completa del empleado (DNI, CUIL) a quien tiene el módulo Personal.
- No se detectó fuga entre roles por props.

**XSS:**
- `dangerouslySetInnerHTML` solo en `app/layout.tsx:37` y `app/presentacion/layout.tsx:17`, con constantes propias (script de tema). Sin riesgo.
- **`app/(app)/sic/[id]/page.tsx:419`**: `<a href={item.reference_link} target="_blank">` con un valor que escribe el solicitante (`NuevaSicForm.tsx:137`) y que ni el front ni `create_sic`/`update_sic_details` validan (H2). Hoy hay 2 links en producción, ninguno con esquema peligroso, y los 2 **sin `http(s)://`**, así que además se renderizan como rutas relativas rotas.
- Las URLs de adjuntos (`FilePreview.tsx:23`, `remitos/[id]/page.tsx:173`) son URLs firmadas de Storage generadas en el servidor.

**Importación de archivos:**
- **Obras (Primavera):** `components/obras/ImportObraModal.tsx` y `ReimportObraModal.tsx` leen el `.xer` o `.csv` **en el navegador** con un parser de texto propio (`lib/importPrimavera.ts`, `lib/csv.ts:63`). No usa `xlsx`, así que no evalúa fórmulas. Valida estructura (WBS, actividades, padres) y la RPC limita a 10.000 ítems en una sola transacción (Fase 2). **No hay límite de tamaño de archivo**: un archivo enorme solo puede colgar la pestaña del propio usuario.
- **Personal** (`components/EmployeeImport.tsx`) y **artículos** (`components/ImportItemsModal.tsx`): mismo parser CSV; `import_employees` limita a 1.000 filas.
- **Exportaciones con `xlsx`:** `json_to_sheet` escribe los textos como celdas de tipo string, sin fórmulas, así que no hay inyección de fórmulas al abrirlas.

---

## 5. Deuda técnica y calidad

- **`tsc --noEmit`: 80 errores** (CLAUDE.md decía ~83): 35 en `components/SicActions.tsx`, 35 en `components/ContractDetail.tsx`, 5 en `ContractForm.tsx`, 3 en `NuevaSicForm.tsx`, 1 en `ProfilePreferences.tsx` y 1 en `app/`. `next.config.js:7-8` tiene `ignoreBuildErrors` e `ignoreDuringBuilds`, con un comentario que dice que era temporal hasta poder compilar localmente (ya se puede).
- **Tipos:** `strict: true`. Solo 2 `any` explícitos (`lib/pendingSics.ts:20`, `lib/remitos.ts:176`), sin `@ts-ignore`. Hay 13 `eslint-disable` (dependencias de hooks e `<img>`), pero **no hay configuración de ESLint**, así que esos comentarios no hacen nada.
- **Errores ignorados:**
  - `components/ContractsList.tsx:205`: `set_contract_alert_attended` sin leer `{ error }`, y luego `notify.success` → **éxito falso**.
  - `components/SicActions.tsx:184`: borra el objeto de Storage antes de la RPC e ignora ambos resultados (ver Fase 1 A2).
  - `components/SicActions.tsx:1217-1218`: mismo patrón al reemplazar un archivo de referencia; si `delete_sic_file` falla, queda una fila apuntando a un archivo borrado.
  - 31 consultas `const { data } = await supabase…` sin leer `error` (p. ej. `components/NuevaSicForm.tsx:159`, `SicActions.tsx:1202`): si fallan, la pantalla muestra vacío en lugar de error.
- **N+1:**
  - `app/(app)/contratos/[id]/page.tsx:68-75` llama a `get_contract_installment_expected_usd` **una vez por cuota** (en paralelo; 54 cuotas hoy, hasta 1.200 por contrato).
  - URLs firmadas archivo por archivo en `sic/[id]/page.tsx:89`, `proveedores/page.tsx:36` y `contratos/[id]/page.tsx:80,113`; existe `createSignedUrls` para pedirlas en lote.
- **Validaciones duplicadas:** el front replica reglas que la base ya impone (roles en `lib/constants.ts`, `lib/modules.ts`, `lib/remitos.ts` `CAN.*`). Es aceptable si la base manda, pero ya hay divergencias: la clave `remitos` existe en `lib/modules.ts:90` y no en `staff_set_user_modules` (Fase 1 B7).
- **Restos:**
  - `e2e/specs/` está vacía (lo de pruebas vive en la rama sin mergear `pruebas-automaticas`, con `supabase/config.toml` y `test-env/`).
  - `tsconfig.tsbuildinfo` está en la raíz pero ignorado.
  - `plans/` está versionado.
- **Cabeceras de seguridad:** ni `next.config.js` ni `vercel.json` definen CSP, `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy` ni `Permissions-Policy`.

---

## 6. Secretos y repositorio

- `.gitignore` excluye `.env*.local`, `.vercel` y `.claude/settings.local.json`; `.claude/worktrees/` está excluido por `.git/info/exclude`. `.env.local` existe y **nunca fue versionado** (no aparece en ningún commit).
- `lib/supabase/config.ts` exige `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` y falla si faltan. No hay otras variables de entorno en el código ni ninguna clave de servidor.
- **Historial completo** (todas las ramas), patrones buscados: JWT, `sb_secret_`, `SUPABASE_SERVICE_ROLE`, tokens de GitHub, Slack, OpenAI/Anthropic y AWS, URLs `postgres://` con credenciales, claves privadas PEM.
  - **0 coincidencias.**
  - `service_role` aparece 12 veces, siempre como **nombre de rol** en `GRANT` de migraciones.
  - **1 coincidencia de `sb_publishable_…`**: `lib/supabase/config.ts`, commit `bba7d89` (2026-09-14), como valor de respaldo; quitada en `a8c3228` (2026-09-30). Es la clave pública (equivalente a anon), pensada para el navegador: **no requiere rotación**, pero quedó escrita en el historial de un repo que es plantilla multi-empresa.
- `.claude/` versionado: `settings.json` (solo permite `npx tsc --noEmit` y el script del flujograma), `launch.json`, agentes y skills. No contienen secretos. No existe `.mcp.json` en el repo.
- `CLAUDE.md` incluye el *project ref* de Supabase y el nombre del proyecto de Vercel. No son secretos, pero conviene saber que son públicos si el repo se comparte.

---

## 7. Hallazgos

### ALTO

**H1 · `next` 14.2.15 con CVEs conocidos y rama sin soporte**
- *Dónde:* `package.json:13`.
- *Riesgo:* bypass del middleware (CVE-2025-29927; mitigado si el deploy está en Vercel), DoS en Server Components y Server Actions, envenenamiento de caché, y problemas del optimizador de imágenes.
- *Corrección:* subir ya a `next@14.2.35` (mismo major, sin cambios de API) y planificar la migración a una rama con soporte (15.x con React 19 exige revisar la app). Tailwind 3 no cambia.

**H2 · XSS almacenado posible por `reference_link`**
- *Dónde:* `app/(app)/sic/[id]/page.tsx:419` (render), `components/NuevaSicForm.tsx:137` y `components/SicActions.tsx` (alta y edición), RPC `create_sic` / `update_sic_details` (sin validación).
- *Escenario:* un solicitante (operativo o área) guarda en un artículo un link con esquema no-web. Quien abre la SIC (jefe, Compras, Gerencia) y hace clic lo ejecuta en el origen de la app, donde las cookies de sesión de `@supabase/ssr` son legibles por JavaScript (no httpOnly).
- *Alcance:* React 18 solo advierte sobre `javascript:` en desarrollo y lo renderiza igual. Que el clic lo ejecute con `target="_blank"` depende del navegador. **No se probó.** Hoy no hay datos maliciosos.
- *Corrección:*
  1. En la base, `CHECK (reference_link ~* '^https?://')` y la misma validación en `create_sic` / `update_sic_details`.
  2. En el front, validar con `new URL()` y aceptar solo `http:`/`https:` (anteponer `https://` si falta, lo que arregla además los 2 links rotos de hoy).
  3. Renderizar con `rel="noopener noreferrer"`.

### MEDIO

**H3 · `getCurrentProfile()` confía en la cabecera `x-profile`**
- *Dónde:* `lib/auth.ts:8-15`, `middleware.ts:107-113`.
- *Riesgo:* si el middleware se saltea (H1) o una ruta queda fuera del matcher, un cliente puede inyectar su propio perfil y ver la interfaz de otro rol. La base sigue protegiendo los datos.
- *Corrección:* al inicio del middleware, borrar siempre cualquier `x-profile` entrante (`requestHeaders.delete("x-profile")` también cuando no hay perfil). Mejor aún, firmar el valor con HMAC o pasar solo `user.id` y leer el perfil con `React.cache()` por request.

**H4 · Sin cabeceras de seguridad HTTP**
- *Dónde:* `next.config.js`, `vercel.json`.
- *Corrección:* `headers()` en `next.config.js` con `Content-Security-Policy` (al menos `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` y `Permissions-Policy`. Una CSP con `script-src` estricta también mitiga H2.

**H5 · Éxito falso y errores silenciados**
- *Dónde:* `components/ContractsList.tsx:205`, `components/SicActions.tsx:184` y `:1217-1218`, y las 31 lecturas sin `error`.
- *Corrección:* leer `{ error }` siempre y mostrar `notify.error`. En borrados, llamar primero a la RPC y recién después a Storage. En páginas de servidor, `throw` o `EmptyState` de error cuando la consulta falla.

**H6 · Los errores de tipos no frenan el build**
- *Dónde:* `next.config.js:7-8`; 80 errores de `tsc` concentrados en `SicActions.tsx` y `ContractDetail.tsx`.
- *Corrección:* regenerar `lib/database.types.ts` (Fase 0 H10), bajar los errores a 0 por archivo y quitar `ignoreBuildErrors`. Hasta entonces, el conteo de CLAUDE.md es la única red.

### BAJO

| # | Dónde | Hallazgo | Corrección |
|---|---|---|---|
| H7 | `app/(app)/contratos/[id]/page.tsx:68-75` | N+1: una RPC por cuota | RPC que devuelva el esperado de todas las cuotas del contrato en una llamada |
| H8 | `sic/[id]/page.tsx:89`, `proveedores/page.tsx:36`, `contratos/[id]/page.tsx:80,113` | Una URL firmada por archivo | `storage.from(b).createSignedUrls(paths, ttl)` |
| H9 | `components/obras/*Modal.tsx`, `EmployeeImport.tsx`, `ImportItemsModal.tsx` | Sin límite de tamaño de archivo antes de `arrayBuffer()` | Rechazar archivos de más de ~10 MB en `FileDropzone` |
| H10 | `package.json:16` | `xlsx` 0.18.5 abandonada en npm (CVEs no alcanzables hoy) | Dejar comentado que nunca se use `XLSX.read`, o migrar al tarball del CDN de SheetJS (0.20.x) |
| H11 | `middleware.ts:12-55` | Inactividad controlada por cookie del cliente | Ajustar en Supabase Auth la vida de la sesión (*time-box*/*inactivity timeout*), Fase 4 |
| H12 | `e2e/specs/` vacía, 13 `eslint-disable` sin ESLint configurado | Restos | Borrar la carpeta o traer las pruebas de la rama `pruebas-automaticas`; quitar los comentarios o configurar ESLint |
| H13 | Historial git (`bba7d89`) | Clave publishable en el historial | Sin acción obligatoria (es pública); si el repo se vuelve plantilla para otras empresas, empezar cada cliente con su propio proyecto y su propia clave (ya previsto) |
| H14 | `app/(app)/sic/[id]/page.tsx:419` | `target="_blank"` sin `rel` | Agregar `rel="noopener noreferrer"` (parte de H2) |

---

## 8. Orden sugerido (sin ejecutar)
1. **H1**: `next@14.2.35`, verificando con `tsc` (sin errores nuevos) y una prueba en el navegador.
2. **H2 + H14**: validar links en la base y en el front.
3. **H3 + H4**: limpiar `x-profile` y agregar cabeceras.
4. **H5 + H6**: errores visibles y build con tipos.

**Fuentes de CVEs:**
- [Next.js Security Update, 11 de diciembre de 2025](https://nextjs.org/blog/security-update-2025-12-11)
- [Vercel KB: CVE-2025-55184 y CVE-2025-55183](https://vercel.com/kb/bulletin/security-bulletin-cve-2025-55184-and-cve-2025-55183)
- [GHSA-5j59-xgg2-r9c4](https://github.com/vercel/next.js/security/advisories/GHSA-5j59-xgg2-r9c4)
- [SheetJS CVE-2023-30533](https://cdn.sheetjs.com/advisories/CVE-2023-30533.html)
- [SheetJS CVE-2024-22363](https://cdn.sheetjs.com/advisories/CVE-2024-22363.html)
- [GitLab Advisory xlsx CVE-2023-30533](https://advisories.gitlab.com/npm/xlsx/CVE-2023-30533/)

La lista de CVE de Next 14.2.x anteriores a diciembre de 2025 (CVE-2025-29927 y siguientes) sale del conocimiento previo del auditor y conviene confirmarla contra el changelog oficial antes de citarla afuera.
