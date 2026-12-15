# SICS / sics-2026 (Sistema de Compras de SerInd)

Circuito de compras interno: SIC (Solicitud Interna de Compras) con roles emisor → jefe de área → Compras → Gerencia → Pañol, más módulo de Contratos. Proyecto **separado** de miconect-web. El método de trabajo (EPCC, no push, secretos) está en `~/.claude/CLAUDE.md`.

## Stack y dónde está qué
- Next 14.2 (App Router) + React 18 + Tailwind 3 + Supabase (`@supabase/ssr`). Repo `lisandrominet-oss/sics-2026`; Supabase `compras-ser-ind` (ref `tzwduipcmtulcutijjxc`); Vercel `compras-ser-ind`. **No existe una base de pruebas**: el dev server usa producción.
- Toda la lógica de transición de estados vive en **funciones RPC `SECURITY DEFINER` de Postgres**, con RLS restrictiva (solo admin escribe directo). El front solo llama RPCs.
- Roles: admin, gerencia, compras, panol, area (= "Jefe de área"), operativo. "Planta" en la base = área. "Ver como" (`acting_as_role`) permite al admin simular roles.
- Migraciones en `supabase/migrations/` (nombre `AAAAMMDDHHMMSS_descripcion.sql`). Se aplican **en vivo con el MCP de Supabase** y además se guardan como archivo.
- `lib/database.types.ts` se regenera cuando cambia el schema.
- UI en `components/ui/*` (Button, Card, Badge, Modal, Skeleton, EmptyState), avisos con Sonner (`lib/notify.ts`), confirmaciones con `useConfirm`.

## Comandos
- Dev: `npm run dev` (puerto 3000; `.claude/launch.json` → `sistema-compras-dev`).
- Typecheck: `npx tsc --noEmit`. **Hoy hay ~83 errores previos** (mayormente `SicActions.tsx`, por tipos de Supabase nullables). Verificar que el cambio **no suma errores nuevos** comparando el conteo (`npx tsc --noEmit | grep -c "error TS"`).
- Build: `npm run build`, pero ojo: `next.config.js` tiene `ignoreBuildErrors` y `ignoreDuringBuilds`, así que **el build no detecta errores de tipos ni de lint**. El typecheck de arriba es la verificación real.
- **No hay tests ni config de ESLint** (`next lint` pediría configurarlo): no correrlo.
- Colores y modo oscuro: por variables CSS (`app/globals.css`, `:root` y `.dark`) mapeadas en `tailwind.config.ts`. La escala `slate` es la neutra de la app (se adapta sola al oscuro); `canvas`, `surface`, `primary`, `attention`, `inverse` son los tokens Fiori. No usar colores crudos (hex) en componentes.
- Flujograma: `bash docs/flujograma-sic-src/regenerar.sh` (debe imprimir `PROBLEMAS: 0`; genera el PDF con Chrome headless).

## Reglas del proyecto
- Cambios de negocio no triviales: preguntar roles, montos y permisos antes de codear (ya hubo roles que no estaban en el pedido original).
- Antes de dar una RPC o migración por buena: **probarla contra la base real con usuarios simulados dentro de una transacción que se deshace**. Leer el código no alcanza (fallaron casts de enum así).
- Cualquier cambio de roles, estados, tope de Gerencia, tipos de compra, avisos o permisos de lectura de las SIC implica actualizar el **flujograma** (`docs/flujograma-sic-src/build.py` y `ROWS` de `make_html.py`) y commitear los 4 archivos de `docs/`.
- Datos personales y correos reales NO van en migraciones ni en el repo (usar `@test.invalid` para pruebas).
- Una sesión que dice "ya se corrigió X" puede estar desactualizada: verificar el archivo real (ej. `@supabase/ssr` debe seguir en `^0.12.7`).
- Si se levanta otro dev server (ej. `npx next dev -p 3200`), usar ese puerto para la prueba visual.

## Verificación antes de dar algo por listo
1. `npx tsc --noEmit` sin errores nuevos respecto de la base.
2. Cambio de schema o RPC: probado en transacción reversible, tipos regenerados, migración guardada.
3. Cambio visual o de flujo: probar en `http://localhost:3000` con la skill `probar-en-chrome`, en claro y oscuro. Con Chrome se usa tu sesión real; el login con Google no se automatiza.
4. Devolución con `/confirmar`.

## Interfaz
- Identidad **SAP Fiori** (Morning Horizon en claro, Evening Horizon en oscuro), solo como estética: sin logo ni nombres de SAP. Barra superior blanca + menú lateral plegable + cabecera de página en banda blanca (`PageHeader`: migas, estado, acciones, datos clave, pestañas) + paneles blancos sobre fondo gris. Azul `primary` para acciones y selección; naranja `attention` (texto en `attention-strong`) solo para "esto espera tu acción" y el tramo actual del recorrido. Tipografía Inter (`next/font`). La identidad anterior ("Hoja enmarcada") queda como historia en `docs/rediseno-b/`.
- **Esquinas rectas**: todos los radios de Tailwind valen 0; `rounded-full` solo para círculos (avatares, puntitos, íconos en círculo). Detalle en `DESIGN.md` §4.
- Reglas de diseño (densidad, tablas, anti-patrones e inventario de componentes): ver `DESIGN.md`.
- La página scrollea como documento: menú y barra superior son `sticky`, no hay paneles con scroll interno.
- Movimiento con CSS nativo y los tokens de `tailwind.config.ts`; toasts con Sonner (`lib/notify.ts`); componentes de `components/ui/*`. Tailwind 3: no migrar a v4.
- Sin Motion/GSAP ni librerías nuevas sin consultar a Lisandro, aunque una skill las sugiera.
- Colores solo por tokens (ver arriba y `DESIGN.md`): `slate` (neutros), `red`/`amber`/`emerald` (solo estados) y `canvas`, `surface`, `primary` (+`hover`/`soft`), `on-primary`, `attention` (+`soft`/`strong`), `inverse`, `on-inverse`, `toast-bad`, `toast-warn`, `scrim`. No hay otras paletas ni hex en componentes (el único hex de tema fuera de `globals.css` es `THEME_COLORS` en `lib/theme.ts`). Sombras: `shadow-card` en tarjetas y paneles, `shadow-pop` solo en lo que flota.
- Táctil: 44 px de alto en celular para controles (`inputClass`, `filterClass`, `Button`); los botones de texto (`variant="link"`) ya suman el área con relleno compensado.
- Chequeo de estilo (skill `design-taste-frontend`, vive en `~/.agents`, no en el repo): `node ~/.agents/skills/design-taste-frontend/scripts/lint.mjs --app components app` debe dar 0 FAIL. No es ESLint: `next lint` sigue sin usarse.
- `/presentacion` (skill `presentacion-a4`): las capturas de `_img/` llevan los datos tapados y se regeneran con `node scripts/capturas-presentacion.js`. Las pestañas de Chrome deben medir 1360 px para capturar la versión de compu.
- Skills de interfaz instaladas (`emil-design-eng`, `mobile-native`, `ask-sonner`, y manuales `/review-animations`, `/improve-animations`, `/break-ui`, `/redesign-existing-projects`) **asesoran, no deciden**: no cambian el sistema de diseño ni instalan paquetes por su cuenta. Las auditorías se entregan como informe o plan y esperan aprobación.
