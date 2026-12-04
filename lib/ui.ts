// Clases compartidas de formularios. El tamaño de letra en móvil (16 px, para que iOS no haga zoom al enfocar) lo fija app/globals.css.
// Fiori: borde gris, al enfocar borde azul (el anillo de teclado lo pone globals.css).
const FOCUS = "transition-colors duration-fast hover:border-slate-400 focus:border-primary focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-primary/20";

export const inputClass = `mt-1 w-full min-h-11 rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:min-h-9 ${FOCUS}`;

// Campo compacto (selects y entradas dentro de tablas y filas).
export const inputCompactClass = `rounded-md border border-slate-300 px-2 py-1 text-sm ${FOCUS}`;

// Control de filtro (búsqueda y selects sobre una lista): misma altura que el campo de formulario, sin margen superior.
export const filterClass = `min-h-11 rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:min-h-9 ${FOCUS}`;

// Etiqueta de campo de formulario.
export const labelClass = "block text-sm font-medium text-slate-900";

// Etiqueta pequeña sobre un título o un dato (sentence case, sin mayúsculas sostenidas).
export const eyebrowClass = "text-[13px] text-slate-500";

// Cifras alineadas en columnas (montos, cantidades, códigos, fechas).
export const numClass = "tabular-nums";

// Pestañas Fiori (enlaces o botones): subrayado azul de 2 px en la activa. Contenedor con línea inferior.
export const tabListClass = "flex gap-6 overflow-x-auto border-b border-slate-200 [scrollbar-width:none]";
export function tabClass(active: boolean) {
  return `-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 pb-3 pt-1 text-sm transition-colors duration-fast ease-out-expo ${
    active ? "border-primary font-semibold text-primary" : "border-transparent text-slate-600 hover:border-slate-300 hover:text-primary"
  }`;
}
// Contador al lado del rótulo de una pestaña.
export const tabCountClass = "rounded-md bg-slate-100 px-1.5 text-xs font-medium tabular-nums text-slate-600";

// Botón de filtro segmentado (Todas / Pendientes de mi acción): seleccionado en azul suave.
export function segmentClass(active: boolean) {
  return `press relative flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1 text-sm font-medium transition-colors duration-fast ease-out-expo sm:min-h-8 ${
    active ? "border-primary bg-primary-soft text-primary" : "border-slate-300 bg-surface text-slate-700 hover:border-primary hover:text-primary"
  }`;
}

// Tablas Fiori (densidad compacta): texto de 12 px, cabecera de 32 px #EFF1F2 (slate-100), filas de ~32 px con línea suave
// y resaltado al pasar el mouse. Toda tabla de la app usa estas clases (salvo las grillas del Roster y la impresión de remitos).
export const tableClass = "w-full border-collapse text-xs";
export const theadClass = "bg-slate-100 text-left text-xs font-medium text-slate-600";
export const thClass = "h-8 px-3 font-medium first:pl-4 last:pr-4";
export const tdClass = "px-3 py-1.5 align-middle first:pl-4 last:pr-4";
export const trClass = "border-t border-slate-200 transition-colors duration-fast hover:bg-slate-50";
// Línea vertical entre columnas (tablas de trabajo: Tablero de SIC, artículos de la SIC). Va en cada celda salvo la primera.
export const colDividerClass = "border-l border-slate-200";
// Celda numérica (importes, cantidades): a la derecha y con cifras tabulares.
export const numCellClass = "text-right tabular-nums";
