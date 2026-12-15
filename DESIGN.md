# DESIGN.md — Sistema de diseño de SICS (SAP Fiori · Morning/Evening Horizon)

SICS usa la estética y la arquitectura de **SAP Fiori** (tema Morning Horizon en claro, Evening Horizon en oscuro).
Es inspiración: sin logo ni nombres de SAP. La marca es la de Servicios Industriales (isotipo en la barra superior).

## 1. Dirección
- ERP denso y sobrio: la jerarquía la dan la tipografía, la grilla y los paneles, no la decoración.
- Cada pantalla responde su pregunta principal en menos de 10 segundos.
- Fondo gris claro (`canvas`) con paneles blancos (`surface`) encima. Azul (`primary`) solo para acciones, selección y enlaces.

## 2. Tipografía
- **Inter** (`next/font`, variable `--font-sans`), pesos 400/500/600/700. Sin fuente mono: cifras con `tabular-nums` (`numClass`).
- Texto base 14 px (`text-sm`); tablas 12 px (`text-xs`, densidad compacta); títulos de página 20 px bold; títulos de panel 15 px semibold.
- Sentence case siempre (sin MAYÚSCULAS sostenidas).

## 3. Color (variables en `app/globals.css`, mapeadas en `tailwind.config.ts`)
Los colores se definen **solo** en `app/globals.css` (y el color de la barra del navegador en `THEME_COLORS`, `lib/theme.ts`). Nada de hex en componentes.

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `canvas` | #F5F6F7 | #12171C | Fondo de la app |
| `surface` | #FFFFFF | #1D232A | Paneles, tablas, barra superior, menú, cabecera de página |
| `primary` (+`hover`, `soft`) | #0070F2 / #0057D2 / #EBF8FF | #4DB1FF / … / #1C344F | Botón primario, pestaña activa, enlaces, ítem de menú activo, fila seleccionada |
| `on-primary` | #FFFFFF | #12171C | Texto sobre `primary` |
| `attention` (+`soft`, `strong`) | #E76500 / #FFF8D6 / #B44F00 | … | "Espera tu acción", tramo actual del recorrido. **Texto siempre en `attention-strong`** (contraste) |
| `inverse` / `on-inverse` | #223548 / blanco | claro / oscuro | Objetos oscuros: avisos (toasts), bisel del celular en la presentación |
| `toast-bad`, `toast-warn` | #AA0808, #B44F00 | iguales | Fondo de avisos de error y advertencia |
| `scrim` | #131E29 | negro | Velo detrás de diálogos y del menú en celular |
| `slate-*` | 50 #F5F6F7 · 100 #EFF1F2 · 200 #E5E5E5 · 300 #D9D9D9 · 500 #556B82 · 900 #131E29 | invertida | Escala neutra: texto, bordes, cabecera de tabla (100) |

### Estados (nunca como decoración)
- Positivo `emerald` (texto #256F3A sobre #EBF5EE), crítico `amber` (#B44F00 sobre #FFF8D6), negativo `red` (#AA0808 sobre #FFEBEB), información `primary`.
- Insignias con `Badge` (`success`, `warning`, `danger`, `info`, `neutral`, `muted`, `critical`).

## 4. Forma, densidad y superficies
- **Esquinas rectas**: todo lo que es caja o botón termina en ángulo recto. En `tailwind.config.ts` todos los radios (`rounded`, `-sm`, `-md`, `-lg`, `-xl`, `-2xl`, `-3xl`) valen 0, así que las clases `rounded-*` que quedan en el código no redondean. `rounded-full` es la única excepción y solo para círculos: avatares, puntitos de estado, íconos dentro de un círculo, contador de la campana y barritas de avance. Nunca en botones con forma de caja o píldora, chips ni insignias (esos van con `rounded-none`); un botón que es solo un ícono en círculo (el "?" de ayuda, la "×" de quitar foto) sigue redondo. Sin `border-radius` en CSS ni radios arbitrarios (`rounded-[…]`) fuera de `/presentacion`.
- Sombras: `shadow-card` (0 2px 8px rgba(19,30,41,.04)) en tarjetas y paneles; `shadow-pop` solo en lo que flota (menús, diálogos, paneles laterales).
- Ritmo de 4/8 px; bordes de 1 px (`slate-200`, `slate-300` en contenedores y campos).
- Táctil: 44 px de alto en celular para controles (`inputClass`, `filterClass`, `Button`).

## 5. Arquitectura de pantalla (floorplan)
1. **Barra superior** (`AppShell`): blanca, 48 px, fija. Isotipo + "Servicios Industriales · Compras", búsqueda de SIC (va al Tablero con `?q=`), "Ver como" (solo admin), notificaciones y menú de usuario (Preferencias, Cerrar sesión).
2. **Menú lateral**: blanco, 240 px, plegable a íconos (preferencia en `localStorage`, `sc_nav_collapsed`); drawer en celular. Las condiciones de cada ítem (rol, módulos, `showObras`) son las de siempre: el menú oculta enlaces, no controla acceso.
3. **Cabecera de página** (`PageHeader`): banda blanca de borde a borde (`.page-band`), primer elemento de la página. Migas (`breadcrumbs`), título + `status`, `description` (datos), acciones a la derecha (1 primaria + secundarias), `content` (datos clave, recorrido: página de objeto) y `tabs` al pie.
4. **Portada** (`/inicio`, estilo launchpad): es adonde llevan el login, "/" y el isotipo. Banda azul suave (`.hero-band`, `primary-soft`) con saludo, búsqueda de SIC y "Nueva SIC"; encima se apoya la tarjeta de resumen con pestañas (Resumen: cifras grandes en peso light con separadores punteados; Módulos: accesos) y debajo tres indicadores: SIC por estado (aro), compras concretadas por mes (línea, monto de SIC cerradas por fecha de cierre; sin permiso de montos, cantidad) y actividad pendiente (5 SIC que esperan tu acción). El naranja `attention` marca solo lo que espera tu acción. El Tablero (`/dashboard`) figura en el menú como "SIC".
5. **Área de trabajo**: fondo `canvas`, relleno 24 px, paneles separados 16 px. Las páginas ocupan **todo el ancho** disponible (sin `max-w-*` centrado: el gris a los costados se ve como paneles sueltos); `LoadingFrame` hace lo mismo. La página scrollea como documento (sin paneles con scroll interno, salvo tablas anchas en horizontal).

## 6. Inventario (usar siempre estos; lo que falte se agrega acá, no en una pantalla)
- `components/ui/*`: `Button`/`buttonClass` (primary, secondary, ghost, link, danger, danger-outline, warning), `Badge`, `Card`/`cardClass`, `TableCard`, `PageHeader`, `Modal`, `Menu`, `InfoTip`, `InfoItem`, `Field`, `EmptyState`, `Skeleton`/`LoadingFrame`, `Pagination`, `Recorrido`, `Avance`, `AppToaster` (Sonner, `lib/notify.ts`), `useConfirm`.
- `lib/ui.ts`: `inputClass`, `inputCompactClass`, `filterClass`, `labelClass`, `eyebrowClass`, `numClass`, `tabListClass`/`tabClass`/`tabCountClass` (pestañas), `segmentClass` (filtro segmentado), `tableClass`/`theadClass`/`thClass`/`tdClass`/`trClass`/`numCellClass`/`colDividerClass` (tablas).
- **Botones, menos cajas**: `primary` (azul lleno) una vez por zona. `secondary` (blanco con borde) solo para **una** acción alternativa al lado de la primaria en la cabecera o al pie de un panel (ej. "Exportar a Excel", "Editar"). Todo lo demás va sin caja: `ghost` (Cancelar, Cerrar, Seguir editando, Anterior/Siguiente, acciones de fila o de barra) o `link` (+ Agregar…, + Comentario). El menú "⋯" va sin borde.
- Dentro de un panel no se arman cajas con borde para agrupar o listar: se separa con divisores (`divide-y`/`border-t slate-200`) o con fondo `slate-50` sin borde. El borde queda para campos de formulario.
- Tablas: 12 px, cabecera `bg-slate-100` de 32 px, filas de ~32 px (`py-1.5`), importes a la derecha con cifras tabulares, filas con línea `slate-200` y resaltado al pasar el mouse. Contenido en peso normal: la negrita queda para el código o identificador. `.tabla-fija-1` fija la primera columna en celular. Quedan aparte las grillas del Roster y la impresión de remitos.
- Tablas de trabajo (Tablero de SIC, artículos de la SIC): líneas verticales entre columnas (`colDividerClass` en cada celda salvo la primera). El Tablero va, en escritorio, en filas de una línea de 32 px (código, asunto, dónde está, monto, fecha límite); el resto del dato va en el `title` de la fila. Lo que espera tu acción se marca con barra y punto `attention`, sin botón por fila. Artículos de la SIC: N° · Artículo (con especificaciones debajo) · Unidad · Cantidad, y después Recibido, Referencia y Cert. de calidad solo si algún artículo los usa.
- Gráficos (`components/charts/*`): `DonutChart` (aro con total al centro y leyenda con cantidad y %) y `LineChart` (una serie con puntos, eje de 3 marcas). Se dibujan en el servidor, sin librerías ni JS, con colores de tokens (`currentColor` + clase de texto); tabla `sr-only` con los datos. Paleta del aro de estados: en aprobación `amber-500`, en Compras `primary/60`, en recepción `primary-hover`, cerradas `emerald-500`, anuladas o rechazadas `slate-300` (validada con daltonismo). Una serie por línea; nunca dos ejes.
- Los `loading.tsx` usan `HeaderSkeleton` (misma banda que `PageHeader`) y paneles con `shadow-card`.

## 7. Prohibido
- Hex o paletas fuera de los tokens (índigo, violeta, celeste sueltos); degradados decorativos; fondos oscuros por defecto.
- Sombras pesadas o en todo; botones primarios múltiples en la misma zona.
- Texto de relleno que explica la pantalla (una aclaración va en `info`).
- Estilos de botón, campo o pestaña duplicados en una pantalla: se usan los del inventario.
- Botones con caja como estilo por defecto y cajas con borde dentro de paneles (ver "Botones, menos cajas" en la sección 6).
- Motion/GSAP o librerías nuevas sin consultar a Lisandro. Tailwind 3 (no migrar a v4).

## 8. Pendiente
- Regenerar las capturas de `/presentacion` (`node scripts/capturas-presentacion.js`, necesita sesión).
- Pestañas de Contratos y Personal: hoy van dentro del contenido (debajo de la cabecera); podrían subir a la banda.
- Tabla compartida (DataTable) si aparecen más listados iguales.
- Inicio: los conteos por estado son `count` exactos; los cierres del período salen de `sic_events` (paso a "cerrada"). Supabase corta en 1000 filas: si los cierres de 12 meses se acercan, pasar a una RPC.
