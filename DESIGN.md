# DESIGN.md — Sistema de Diseño del ERP

> Adaptado al sistema real de SICS ("Hoja enmarcada", rediseño B). Los valores salen de `app/globals.css` y `tailwind.config.ts`; si cambian ahí, se actualizan acá. Lo que el texto original pedía y todavía no está aplicado figura en la sección 8.

## 1. Dirección Estética
- **Estilo:** Técnico corporativo de alta densidad (inspirado en ERPs empresariales clásicos y modernos).
- **Principio rector:** La jerarquía visual proviene de la tipografía, la alineación en cuadrícula y el espacio funcional, no de cajas ni decoraciones.
- **Objetivo por pantalla:** Cada vista debe responder su pregunta o tarea operativa principal en menos de 10 segundos.

## 2. Tipografía
- **Principal (UI y formularios):** IBM Plex Sans, cargada con `next/font` en `app/layout.tsx` (pesos 400, 500, 600; variable `--font-sans`).
- **Cifras, SKUs, códigos contables, fechas y montos:** `tabular-nums` para alinear columnas numéricas. Fuente monoespaciada (IBM Plex Mono): **pendiente**, ver sección 8.
- **Prohibidas (NUNCA usar):** Inter, Roboto, Open Sans, Lato, Arial. (`system-ui` queda hoy solo como respaldo de carga en `tailwind.config.ts`; ver sección 8.)

## 3. Paleta de Color (Variables CSS)
Un solo color dominante y un solo color de acento, más neutros para superficies y bordes. Las variables viven en `app/globals.css` (`:root` claro y `.dark` oscuro) y se usan **solo como clases de Tailwind**: nunca hex en componentes.

| Rol | Token (clase) | Claro | Oscuro |
|---|---|---|---|
| Fondo general (canvas) | `frame` | `#E8ECF2` | `#0D0E10` |
| Superficie (tablas, paneles, hoja) | `sheet` | `#FFFFFF` | `#16171A` |
| Borde fino 1px | `slate-200` | `#DFE4EB` | `#2A2D33` |
| Dominante (texto principal, barra, navegación) | `ink` / `on-ink` | `#101A2B` | `#ECEEF2` |
| Acento | `brand` / `on-brand` | `#F5C400` | `#F5C400` |

- **Acento `brand` (amarillo):** solo para "esto espera tu acción" y el tramo actual del recorrido. No es decoración ni color de botón por defecto.
- **Neutros:** la escala `slate` es la neutra de la app (se adapta sola al oscuro).
- **Velo de modales:** `scrim`.

### Colores Semánticos (Prohibido usarlos como decoración)
- **Éxito** (objetivo cumplido / aprobado / conciliado): `emerald` (texto `emerald-600` `#059669`).
- **Atención** (requiere atención / pendiente): `amber` (texto `amber-600` `#D97706`).
- **Error** (problema / bloqueo / error crítico): `red` (texto `red-600` `#DC2626`).
- **Info** (estado neutro / en proceso): `slate`. No hay azul informativo: la app no tiene paleta azul (ver sección 8).

Única excepción documentada a "sin hex": los dos fondos de los toasts de error y aviso en `components/ui/AppToaster.tsx`.

## 4. Espaciado, Densidad y Superficies
- **Ritmo geométrico:** Escala estricta en múltiplos de `4px` y `8px` (`4, 8, 12, 16, 24, 32px`).
- **Bordes y elevación:** Bordes finos (`1px solid`) en lugar de sombras difuminadas. Sin sombras en reposo: solo `shadow-pop` en lo que flota (menús, popovers, toasts).
- **Radios actuales** (`tailwind.config.ts`): `rounded-md` 4px (detalles), `rounded-lg` 6px (botones e inputs), `rounded-xl` 8px (tarjetas), `rounded-2xl` 16px (hoja y menú). El objetivo de 2–4px en controles está en la sección 8.
- **Tablas de alta densidad:** Filas compactas, encabezados fijos, alineación a la derecha para importes y códigos con `tabular-nums`.
- **Táctil:** 44px de alto en celular para controles (`inputClass`, `filterClass`, `Button`).

## 5. Arquitectura de Pantallas (Zoned Layout)
- **Zona superior:** Barra de contexto, acciones principales y resumen ejecutivo (máximo 1 a 3 KPIs críticos).
- **Zona media:** Análisis, filtros avanzados o flujo de trabajo principal.
- **Zona inferior:** Tabla operativa de detalle con paginación y acciones por lote.

La página scrollea como documento: menú y barra superior son `sticky`, sin paneles con scroll interno.

## 6. Inventario de Componentes Reutilizables
- **Botones:** `components/ui/Button.tsx` (incluye `variant="link"` con área táctil compensada).
- **Inputs y Formularios:** `lib/ui.ts` (`inputClass`, `filterClass`, `eyebrowClass`), `components/ui/Field.tsx`, `components/ui/ArticleCombobox.tsx`, `components/ui/EmployeePicker.tsx`, `components/ui/FileDropzone.tsx`.
- **Tablas / DataGrid:** no hay DataGrid común; las tablas son inline por pantalla (ej. `components/UsersTable.tsx`, `components/CatalogManager.tsx`). Apoyos: `components/ui/Pagination.tsx`, `components/ui/Avance.tsx` (barras de avance en vez de frases).
- **Modales / Drawers / Menús:** `components/ui/Modal.tsx`, `components/ui/Menu.tsx` (menú ⋯ de acciones secundarias), `components/ui/PromptDialog.tsx`, `components/ui/ConfirmProvider.tsx` (`useConfirm`).
- **Otros:** `Card`, `Badge`, `Skeleton`, `EmptyState`, `PageHeader`, `InfoTip`, `InfoItem`, `Recorrido`, `Spinner`, `LoadingFrame` (todos en `components/ui/`). Toasts con Sonner vía `lib/notify.ts`.

## 7. Patrones Prohibidos ("Anti-Slop")
- CERO degradados púrpuras, índigo o fondos brillantes sobre blanco.
- CERO cuadrículas genéricas de "tres tarjetas redondeadas con íconos de colores".
- CERO sombras suaves genéricas (`0.1-opacity drop shadows`) en todos los contenedores.
- CERO texto de relleno (`Lorem ipsum` o `"Feature 1 / Feature 2"`).
- CERO creación de estilos duplicados para botones o inputs ya existentes.

## 8. Pendiente de decidir
Diferencias entre la versión original de este documento y lo que hoy está en el código. No se aplican hasta que Lisandro lo apruebe:
1. **Acento azul corporativo** en vez del amarillo `brand`. (`app/globals.css` ya aclara que tinta y amarillo son provisorios hasta tener el azul exacto de la indumentaria.) Implica también revisar la regla de CLAUDE.md que prohíbe azules.
2. **Radios de 2–4px** en botones e inputs (hoy 6px) y 0–4px en contenedores de datos (hoy 8px tarjetas, 16px hoja).
3. **Fuente monoespaciada** (IBM Plex Mono) para montos, códigos y fechas.
4. **Quitar `system-ui`** del respaldo de `fontFamily.sans` en `tailwind.config.ts`.
5. **Estado "info" azul** como color semántico propio.
6. **DataGrid común** (encabezados fijos, importes a la derecha, paginación y acciones por lote) en lugar de tablas inline.
