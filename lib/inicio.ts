import type { SicStatus } from "@/lib/constants";

// Cálculos del Inicio. Todo es puro: la página trae los datos (lo que la RLS deja leer) y acá se agrupan.

export type Serie = { key: string; label: string; value: number };

const TZ = "America/Argentina/Buenos_Aires";
const monthKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" });
const monthLabelFmt = new Intl.DateTimeFormat("es-AR", { timeZone: TZ, month: "short" });
const monthLongFmt = new Intl.DateTimeFormat("es-AR", { timeZone: TZ, month: "long" });

/** "2026-12" en hora de Argentina. */
export function monthKey(date: Date | string): string {
  return monthKeyFmt.format(typeof date === "string" ? new Date(date) : date);
}

/** Inicio del mes ("2026-12") como instante: Argentina no tiene horario de verano, siempre -03:00. */
export function monthStartIso(key: string) {
  return `${key}-01T00:00:00-03:00`;
}

/** Los últimos `count` meses (el actual al final), con etiqueta corta ("dic") y nombre ("diciembre"). */
export function lastMonths(count: number, now = new Date()) {
  const [y, m] = monthKey(now).split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    // Mediodía del día 15: lejos de cualquier borde de zona horaria.
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 15, 12));
    return { key: monthKey(d), label: monthLabelFmt.format(d).replace(".", ""), name: monthLongFmt.format(d) };
  });
}

export const PERIODOS = [3, 6, 12] as const;
export type Periodo = (typeof PERIODOS)[number];
export function parsePeriodo(raw: string | undefined): Periodo {
  const n = Number(raw);
  return (PERIODOS as readonly number[]).includes(n) ? (n as Periodo) : 6;
}

// Estados agrupados por tramo del circuito, para el gráfico circular. Entre todos cubren los 14 estados.
// Color: los tramos en curso en azul de claro a oscuro (avanzan), la aprobación en naranja como en sus insignias,
// cerradas en verde (positivo) y lo que no siguió en gris. Validado con el chequeo de paletas (dataviz).
export const GRUPOS_ESTADO: { key: string; label: string; statuses: SicStatus[]; color: string; activa: boolean }[] = [
  {
    key: "aprobacion",
    label: "En aprobación",
    statuses: ["pendiente_aprobacion_jefe", "en_observacion", "pendiente_validacion_tecnica", "pendiente_aprobacion_gerencia"],
    color: "text-amber-500",
    activa: true,
  },
  { key: "compras", label: "En Compras", statuses: ["enviada", "cotizando", "aprobada"], color: "text-primary/60", activa: true },
  { key: "recepcion", label: "En recepción", statuses: ["orden_emitida", "recibida"], color: "text-primary-hover", activa: true },
  { key: "cerradas", label: "Cerradas", statuses: ["cerrada"], color: "text-emerald-500", activa: false },
  {
    key: "sin-curso",
    label: "Anuladas o rechazadas",
    statuses: ["anulada", "rechazada_jefe", "rechazada_compras", "rechazada_gerencia"],
    color: "text-slate-300",
    activa: false,
  },
];

export type Cierre = { sic_id: string; created_at: string; currency: string; amount: number | null };

/**
 * Compras concretadas por mes: suma (o cantidad) de las SIC cerradas en cada mes, por la fecha del cierre.
 * Si una SIC tuviera dos cierres, cuenta el último.
 */
export function cierresPorMes(cierres: Cierre[], months: ReturnType<typeof lastMonths>, mode: "monto" | "cantidad", currency = "ARS") {
  const latest = new Map<string, Cierre>();
  for (const c of cierres) {
    const prev = latest.get(c.sic_id);
    if (!prev || prev.created_at < c.created_at) latest.set(c.sic_id, c);
  }
  const sums = new Map<string, number>();
  const otras = new Map<string, number>();
  for (const c of Array.from(latest.values())) {
    const k = monthKey(c.created_at);
    if (mode === "cantidad") {
      sums.set(k, (sums.get(k) ?? 0) + 1);
    } else if (typeof c.amount === "number") {
      if (c.currency === currency) sums.set(k, (sums.get(k) ?? 0) + c.amount);
      else otras.set(c.currency, (otras.get(c.currency) ?? 0) + c.amount);
    }
  }
  const serie: Serie[] = months.map((m) => ({ key: m.key, label: m.label, value: sums.get(m.key) ?? 0 }));
  return { serie, otras: Array.from(otras.entries()).map(([cur, total]) => ({ currency: cur, total })) };
}

/** Monto abreviado en partes, para la cifra grande: { value: "5,4", unit: "M" }. */
export function montoPartes(n: number): { value: string; unit: string } {
  if (n >= 1_000_000) return { value: (n / 1_000_000).toLocaleString("es-AR", { maximumFractionDigits: 1 }), unit: "M" };
  if (n >= 1_000) return { value: Math.round(n / 1_000).toLocaleString("es-AR"), unit: "mil" };
  return { value: Math.round(n).toLocaleString("es-AR"), unit: "" };
}

/** Monto abreviado en una línea, para ejes y etiquetas: $ 1,2 M · $ 850 mil. */
export function formatMontoCorto(n: number): string {
  const { value, unit } = montoPartes(n);
  return `$ ${value}${unit ? ` ${unit}` : ""}`;
}
