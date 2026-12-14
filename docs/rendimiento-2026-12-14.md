# Por qué SICS se siente lento — medición del 14/12/2026

Investigación de solo lectura: no se cambió código del repo. Para medir se usó una **copia aparte** del proyecto (en el scratchpad, fuera del repo) con un registro temporal de cada llamada a Supabase, compilada en modo producción y servida en `localhost:3200`. Se navegó con la sesión real de Chrome. También se midió el dev server (`localhost:3000`) y producción (`serind.miconect.com`). La base es de producción y solo se leyó.

## Resumen en una línea

**No son las cajas de los botones ni el JavaScript.** Lo que tarda son los **viajes a Supabase hechos uno detrás de otro** (cada uno espera al anterior), sumados a **decenas de consultas en segundo plano** por el precargado de los links del menú. En el navegador, la interacción responde en 33 ms.

## Contexto que cambia todo: dónde corre cada cosa

| Tramo | Tiempo por viaje a Supabase |
|---|---|
| Vercel (`gru1`, São Paulo) → Supabase (`sa-east-1`, São Paulo) | ~10–30 ms (estimado: misma región) |
| Tu Mac (dev server) → Supabase São Paulo | **~110–330 ms** (medido; el primero, en frío, ~1 s) |

En la nube cada viaje cuesta poco. **En local cuesta 5 a 10 veces más**, así que cada consulta en serie se nota mucho más en el dev server que en producción.

## 1. Tiempo de servidor por pantalla

### Detalle de SIC (`/sic/[id]`, SIC con 3 artículos y 4 archivos)

Cascada medida en la copia de producción en local (ms desde el inicio del pedido):

| # | Paso (en serie) | Consultas | Inicio → fin |
|---|---|---|---|
| 1 | Middleware: `auth.getUser()` (va al servidor de Auth) | 1 | 7 → 338 |
| 2 | Middleware: perfil (`profiles`) | 1 | 342 → 600 |
| 3 | Página: la SIC (`sics` + embeds) ‖ layout: `obras_access` | 2 en paralelo | 618 → 906 |
| 4 | Página: 12 consultas en paralelo (eventos, archivos, artículos, proyectos, proveedores, hijas, finanzas, OC, montos de OC, proveedores de OC, tope) | 12 | 910 → 1304 |
| 5 | Una URL firmada **por archivo** (`createSignedUrl`), recién después del paso 4 | 4 | 1307 → 1833 |
| 6 | Conteo de `project_nodes` del proyecto | 1 | 1834 → 2027 |
| (7) | Si la SIC tiene ítem de obra: `fetchNodePaths`, **una consulta por nivel del árbol** | 1 por nivel | — |
| (8) | Si es del área: `can_manage_obras` | 1 | — |

- **6 viajes en serie (hasta 8)**. Contenido completo a los **~2,0 s** en local. El paso 3 podría ir junto con el 4 (casi todas usan solo `params.id`), el 5 se puede resolver en una sola llamada (`createSignedUrls`) y el 6 puede ir en el paquete del paso 4.
- **20 consultas** propias de la página + **36 más en segundo plano** por precargado (punto 3 de las causas). Total medido al abrir el detalle: **54 llamadas a Supabase**.

### Tablero (`/dashboard`)

| # | Paso (en serie) | Consultas | Inicio → fin |
|---|---|---|---|
| 1 | Middleware: `auth.getUser()` | 1 | 8 → 222 |
| 2 | Middleware: perfil | 1 | 225 → 364 |
| 3 | `get_pending_quality_certificates` ‖ `obras_access` | 2 | 382 → 607 |
| 4 | Lista de SIC + 3 conteos + pendientes + proyectos | 6 | 596 → 908 |

- **4 viajes en serie**, ~0,9 s en caliente (en frío, con la conexión nueva: 2,3 s de TTFB). La RPC de certificados va sola antes del paquete, aunque solo la necesita el filtro "Certificados pendientes".
- Si hay texto en el buscador se suma otro viaje en serie (`sic_items` por descripción).
- Al cargar, además, **se renderiza el Tablero entero 2 veces más** en segundo plano (precargado de las pestañas y píldoras que apuntan al mismo `/dashboard`): 14 consultas extra.
- Total medido al abrir el Tablero: **~60 llamadas a Supabase** para mostrar 9.

### La base no es el cuello de botella

Hay 35 SIC, 128 artículos y 156 eventos: los datos son mínimos. Cada consulta tarda lo mismo que un "ping" al servicio de Auth (~100 ms desde la Mac), o sea que **casi todo es red, no tiempo de la base**. El asesor de Supabase marca 11 políticas RLS con `auth.uid()` sin envolver y 80 FK sin índice: con este volumen no pesan hoy; quedan como deuda para cuando crezca.

## 2. JavaScript que baja al navegador (`next build`)

| Ruta | First Load JS (gzip) |
|---|---|
| Compartido por todas | 87,3 kB |
| `/dashboard` | **188 kB** (página 7,2 kB) |
| `/sic/[id]` | **207 kB** (página 18,7 kB) |
| `/inicio` | 97,5 kB (+ chunks del layout) |
| `/presentacion` (referencia, la más pesada) | 281 kB |

Trozos más pesados de las pantallas con sesión (gzip):

| Chunk | Tamaño | Qué es |
|---|---|---|
| `4830d403` | 52,5 kB | React / Next (inevitable) |
| `4846` | 54,2 kB | `@supabase/supabase-js` de navegador (realtime, storage, etc.) |
| `5769` | 30,9 kB | runtime de Next |
| `851a59d1` | 14,1 kB | `auth-js` (GoTrue) |
| `app/(app)/sic/[id]/page` | 18,3 kB | `SicActions` + `SicAward` + resto del detalle |
| `2675` | 9,3 kB | Sonner (avisos) |

- `xlsx` ya se carga recién al exportar (`import()` dinámico): no pesa en la carga.
- `SicActions` (~1.900 líneas) pesa ~18 kB gzip: **no es un problema de tamaño**.
- En el dev server baja **14 MB** de JS sin comprimir (modo desarrollo); no representa producción.

## 3. Navegador: carga e interacción

| Medición | Dev (`:3000`) | Build prod. en local (`:3200`) | Producción (Vercel) |
|---|---|---|---|
| Tablero, carga completa (DCL) | 1,0 s | 0,9 s | **0,43–0,53 s** (4 cargas); **3,0 s** la primera (función en frío) |
| Detalle SIC, carga completa (DCL) | — | 2,1 s | **0,60–0,66 s** (4 cargas) |
| Clic Tablero → detalle SIC (contenido visible) | **1,3 / 1,4 / 4,1 s** | 0,9 / 1,3 / 1,4 s | **0,64 / 0,71 / 1,0 s** |
| Clic detalle → Tablero (dentro de 30 s) | ~30 ms (caché del router) | ~50 ms | 40–500 ms |
| Precargas en segundo plano al abrir una página | (dev no precarga) | 18 | **18, ~490 ms c/u** |
| Tareas largas (> 50 ms) al cargar el detalle | — | — | **0** |
| Clic en un botón de la página hasta que pinta | — | — | **33 ms** (2 cuadros) |

- La interfaz responde al instante: **el navegador no es el problema**.
- **Después de cada acción** (aprobar, emitir OC, etc.) `SicActions` llama a una RPC y luego `router.refresh()` (11 lugares), que vuelve a hacer toda la cascada del detalle: ~0,8 s en producción, **~2,3 s en local**. Esa es la espera que más se siente al trabajar una SIC.
- La primera visita después de un rato sin uso tardó 3 s en producción (arranque en frío de la función de Vercel). Es una sola muestra: confirmar antes de actuar.

## Causas principales y arreglos propuestos (por prioridad)

| # | Causa | Arreglo propuesto | Impacto estimado | Riesgo / costo |
|---|---|---|---|---|
| 1 | **Cascada del detalle de SIC**: 6–8 viajes en serie, firma de archivos uno por uno, nodos de obra un viaje por nivel. Se repite entera en cada `router.refresh()` después de una acción. | Lanzar la consulta de la SIC junto con las otras 12 (las que dependen de `parent_sic_id` o `project_id` van como embed o en un segundo paso chico); firmar todos los archivos con **una sola** `createSignedUrls`; meter el conteo de `project_nodes` en el paquete; traer la ruta del ítem de obra con una sola consulta (la columna `path` de ancestros ya existe). | De 6 viajes a 2–3. Local: **~2,0 s → ~0,9 s**. Prod.: ~0,6 → ~0,35 s. Mismo ahorro en **cada acción** sobre la SIC. | Bajo: solo `page.tsx` del detalle y `lib/obras.ts`. Sin cambios de base. |
| 2 | **Middleware valida la sesión contra el servidor de Auth** (`getUser()`) en cada pedido, incluidos los precargados, y después busca el perfil: 2 viajes en serie antes de empezar a renderizar. | Cambiar a `auth.getClaims()`: el proyecto ya firma los tokens con clave asimétrica (ES256), así que se verifica **sin salir a la red**. El perfil se sigue consultando (necesario para `active`, rol y módulos). | −1 viaje en **todas** las páginas y precargas: **−110–330 ms** por navegación en local, −15–30 ms en prod. La mitad de las llamadas del middleware desaparecen. | Medio: con `getClaims` una sesión cerrada sigue válida hasta que vence el token (1 h por defecto). Lo compensa que el perfil `active` se sigue chequeando en cada pedido. Decisión de Lisandro. |
| 3 | **Tormenta de precargas**: el menú lateral tiene 16 links con precargado por defecto, y las pestañas del Tablero 2 más. Al abrir cualquier página salen 18 pedidos en segundo plano: ~36–40 llamadas a Supabase y 18 invocaciones de Vercel. En local ocupan las 6 conexiones que el navegador abre por servidor, y un clic hecho en ese momento queda en cola. El Tablero se renderiza entero 2 veces de más. | `prefetch={false}` en los links del menú (`AppShell`) y en las pestañas y píldoras del Tablero (las filas de SIC ya lo tienen). Alternativa: precargar solo al pasar el mouse. | Por página: **de ~60 a ~10 llamadas a Supabase** y de 19 a 1 invocación de Vercel. Clics justo después de cargar sin cola. Las pantallas con `loading.tsx` siguen mostrando el esqueleto al instante. | Bajo, pero toca `AppShell.tsx` y el Tablero: coordinar con la sesión que está editando componentes. |
| 4 | **Tablero: RPC de certificados en serie** antes del paquete principal (y la búsqueda por artículos, otro viaje más). | Lanzar `get_pending_quality_certificates` dentro del `Promise.all`; solo esperarla antes cuando el filtro activo es "Certificados pendientes". | −1 viaje: **−200 ms** en local, −20 ms en prod. | Muy bajo. |
| 5 | **Probar en local exagera la lentitud**: dev server en Argentina contra Supabase en São Paulo (5–10× más latencia por viaje), compilación en la primera visita y 14 MB de JS de desarrollo. | Juzgar la velocidad en `serind.miconect.com` o con `next build && next start`. Los arreglos 1–4 bajan también la espera en local, porque atacan la cantidad de viajes. | Expectativa: lo que en local tarda 1,3–4 s, en producción tarda 0,6–1 s. | Ninguno. |

**Lo que no conviene tocar ahora:** el tamaño del JS (188–207 kB, razonable; sacar `supabase-js` del navegador obligaría a pasar todas las RPC a server actions), las cajas o bordes (sin efecto medible), y los índices/RLS de la base (los datos son mínimos). Los arranques en frío de Vercel (3 s, una muestra) se pueden revisar después de 1–4 si siguen molestando.

## Orden sugerido

1 → 3 → 4 → 2. El 1 y el 4 son cambios aislados de página. El 3 depende de coordinar `AppShell`. El 2 necesita tu decisión sobre el vencimiento de sesión. Después de cada uno se repite esta medición con el mismo método (copia instrumentada + Chrome) para comparar números.

## Resultado del arreglo 1 (cascada del detalle), mismo método

| Medición (build de producción en local) | Antes | Después |
|---|---|---|
| Rondas de consultas a Supabase de la página (sin contar el middleware) | 4–6 en serie | **2** |
| Contenido completo del detalle (SIC con 4 archivos, desde el inicio del pedido) | ~2.030 ms | **~735 ms** |
| Clic Tablero → detalle (3 SIC) | 900 / 1.285 / 1.405 ms | **629 / 716 / 839 ms** |
| Texto de las 36 páginas de detalle (35 SIC + una en modo edición) | — | idéntico; mismos 50 links firmados, todos responden 200 |

## Cómo se midió (para repetirlo)

- Copia del árbol de trabajo en el scratchpad, sin `.git` ni `node_modules` (enlazado). Ahí, y solo ahí, se agregó `lib/timing.ts`: un `fetch` que registra inicio, fin y ruta de cada llamada, pasado a `createServerClient` (`global.fetch`) en `lib/supabase/server.ts` y `middleware.ts`. Luego `next build && next start -p 3200`.
- Chrome con la sesión real (las cookies de `localhost` valen para cualquier puerto). Navigation Timing para TTFB/DCL, Resource Timing para precargas y llamadas del navegador, y observadores `longtask`/`event` para la interacción.
- Producción: mismas medidas sobre `serind.miconect.com`, 4 recargas por pantalla en un iframe oculto y 3 clics de ida y vuelta Tablero ↔ detalle.
- La base solo se leyó (conteos de tablas y asesor de rendimiento). Región: Supabase `sa-east-1`, Vercel `gru1` (`vercel.json`). Las claves JWKS públicas del proyecto son ES256.
