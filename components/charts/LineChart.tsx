import { cn } from "@/lib/cn";
import type { Serie } from "@/lib/inicio";

/** Tope "redondo" del eje: 1, 2, 2,5 o 5 por potencia de 10, por encima del máximo. */
function niceMax(max: number) {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * pow >= max) return step * pow;
  }
  return 10 * pow;
}

// Línea de una sola serie con puntos (p. ej. un valor por mes). La línea es SVG estirado al ancho (trazo de 2 px
// que no se deforma); ejes, etiquetas y puntos son HTML para que el texto no escale y los puntos sigan redondos.
// Se dibuja en el servidor, sin JS: el valor de cada punto aparece al pasar el mouse; el último queda rotulado.
export default function LineChart({
  data,
  format = (n) => n.toLocaleString("es-AR"),
  label,
  valueHeader = "Valor",
  className,
}: {
  data: Serie[];
  format?: (n: number) => string;
  /** Resumen para lectores de pantalla y título de la tabla oculta. */
  label: string;
  valueHeader?: string;
  className?: string;
}) {
  const top = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const n = data.length;
  // Los puntos no tocan los bordes: 4 % de aire a cada lado.
  const x = (i: number) => (n <= 1 ? 50 : 4 + (i / (n - 1)) * 92);
  const y = (v: number) => (Math.max(v, 0) / top) * 100;
  const points = data.map((d, i) => `${x(i)},${100 - y(d.value)}`).join(" ");
  const ticks = [top, top / 2, 0];
  const last = n - 1;

  return (
    <figure className={className}>
      <div aria-hidden="true" className="flex gap-2">
        {/* Eje vertical: tres marcas (tope, mitad y cero). */}
        <div className="relative h-40 w-16 shrink-0">
          {ticks.map((t, i) => (
            <span
              key={i}
              className="absolute right-0 -translate-y-1/2 whitespace-nowrap text-[11px] tabular-nums text-slate-500"
              style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}
            >
              {format(t)}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative h-40">
            {ticks.map((_, i) => (
              <div
                key={i}
                className={cn("absolute inset-x-0 border-t", i === ticks.length - 1 ? "border-slate-300" : "border-dashed border-slate-200")}
                style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}
              />
            ))}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
              <polyline
                points={points}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="text-primary"
              />
            </svg>
            {data.map((d, i) => (
              <div
                key={d.key}
                className="group absolute flex h-7 w-7 -translate-x-1/2 translate-y-1/2 items-center justify-center"
                style={{ left: `${x(i)}%`, bottom: `${y(d.value)}%` }}
                title={`${d.label}: ${format(d.value)}`}
              >
                <span className="h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-surface transition-transform duration-fast group-hover:scale-125" />
                <span
                  className={cn(
                    "pointer-events-none absolute bottom-full mb-0.5 whitespace-nowrap rounded-md px-1 text-xs font-medium tabular-nums text-slate-700",
                    // El último punto está pegado al borde derecho: su etiqueta se alinea hacia adentro.
                    i === last && n > 1 && "right-0",
                    i !== last && "opacity-0 transition-opacity duration-fast group-hover:opacity-100"
                  )}
                >
                  {format(d.value)}
                </span>
              </div>
            ))}
          </div>
          <div className="relative mt-2 h-4">
            {data.map((d, i) => (
              <span
                key={d.key}
                className={cn("absolute -translate-x-1/2 text-xs", i === last ? "font-medium text-slate-700" : "text-slate-500")}
                style={{ left: `${x(i)}%` }}
              >
                {d.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Mes</th>
            <th scope="col">{valueHeader}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.label}</th>
              <td>{format(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
