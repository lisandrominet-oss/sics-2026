import Link from "next/link";
import { cn } from "@/lib/cn";

export type DonutSegment = {
  key: string;
  label: string;
  value: number;
  /** Clase de color de texto (token): pinta el aro con `currentColor` y la muestra de la leyenda con `bg-current`. */
  color: string;
  href?: string;
};

const SIZE = 168;
const STROKE = 18;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;
// Separación de 2 px entre tramos (se ve el fondo de la tarjeta).
const GAP = 2;

// Gráfico circular (aro) con el total al centro y leyenda con cantidad y porcentaje. SVG de tamaño fijo dibujado en
// el servidor: sin JS, colores por tokens (claro y oscuro solos). La leyenda nombra cada tramo, así el color no es
// la única pista; la tabla oculta repite los datos para lectores de pantalla.
export default function DonutChart({
  segments,
  centerLabel,
  label,
  className,
}: {
  segments: DonutSegment[];
  centerLabel: string;
  /** Resumen para lectores de pantalla. */
  label: string;
  className?: string;
}) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const visible = segments.filter((s) => s.value > 0);
  const gap = visible.length > 1 ? GAP : 0;

  let offset = 0;
  const arcs = visible.map((s) => {
    const length = (s.value / total) * C;
    const arc = { ...s, dash: Math.max(length - gap, 0.5), offset };
    offset += length;
    return arc;
  });

  return (
    // Aro y leyenda lado a lado solo cuando la tarjeta ocupa todo el ancho (sm a lg). En 3 columnas (lg+) la tarjeta
    // mide ~330 px: lado a lado la tabla no entra y se sale del panel, así que va abajo del aro.
    <figure className={cn("flex min-w-0 flex-col items-center gap-5 sm:flex-row lg:flex-col", className)}>
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} className="-rotate-90" aria-hidden="true">
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" strokeWidth={STROKE} className="stroke-slate-100" />
          {arcs.map((a) => (
            <circle
              key={a.key}
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              fill="none"
              stroke="currentColor"
              strokeWidth={STROKE}
              strokeDasharray={`${a.dash} ${C - a.dash}`}
              strokeDashoffset={-a.offset}
              className={cn(a.color, "transition-opacity duration-fast hover:opacity-80")}
            >
              <title>{`${a.label}: ${a.value}`}</title>
            </circle>
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-light tabular-nums leading-none text-slate-900">{total.toLocaleString("es-AR")}</span>
          <span className="mt-1 text-xs text-slate-500">{centerLabel}</span>
        </div>
      </div>

      <table className="w-full min-w-0 border-collapse text-[13px]">
        <caption className="sr-only">{label}</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Estado</th>
            <th scope="col">SIC</th>
            <th scope="col">Porcentaje</th>
          </tr>
        </thead>
        <tbody>
          {segments.map((s) => {
            const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
            const name = (
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className={cn("h-2.5 w-2.5 shrink-0 rounded-[3px] bg-current", s.color)} />
                <span className="truncate">{s.label}</span>
              </span>
            );
            return (
              <tr key={s.key} className="border-t border-slate-200 first:border-t-0">
                <th scope="row" className="py-1.5 pr-2 text-left font-normal text-slate-700">
                  {s.href ? (
                    <Link href={s.href} className="block hover:text-primary hover:underline">
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                </th>
                <td className={cn("py-1.5 text-right font-medium tabular-nums", s.value > 0 ? "text-slate-900" : "text-slate-400")}>{s.value}</td>
                <td className="w-12 py-1.5 text-right tabular-nums text-slate-500">{pct}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </figure>
  );
}
