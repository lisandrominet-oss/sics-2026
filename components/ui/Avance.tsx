import { cn } from "@/lib/cn";
import { numClass } from "@/lib/ui";

// Avance de una cantidad (recibido sobre esperado): barrita + número. Verde cuando está completo.
// Reemplaza frases como "50/100 recibido". `faltante` suma una marca de lo que el proveedor no entrega.
export default function Avance({
  hecho,
  total,
  faltante = 0,
  className,
}: {
  hecho: number;
  total: number;
  faltante?: number;
  className?: string;
}) {
  const esperado = Math.max(total - faltante, 0);
  const pct = esperado > 0 ? Math.min(100, Math.round((hecho / esperado) * 100)) : 100;
  const completo = hecho >= esperado;
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
        <span className={cn("block h-full rounded-full", completo ? "bg-emerald-600" : "bg-primary")} style={{ width: `${pct}%` }} />
      </span>
      <span className={cn(numClass, "text-xs", completo ? "text-emerald-700" : "text-slate-600")}>
        {hecho}/{esperado}
        <span className="sr-only"> recibido</span>
      </span>
      {faltante > 0 && (
        <span className={cn(numClass, "text-xs text-amber-700")} title={`${faltante} no se entregan`}>
          −{faltante}
          <span className="sr-only"> no se entregan</span>
        </span>
      )}
    </span>
  );
}
