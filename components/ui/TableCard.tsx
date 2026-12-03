import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

// Panel Fiori para tablas y listas: superficie blanca, borde, radio 12 px y sombra suave, con barra de título opcional
// (título + cantidad a la izquierda, acciones a la derecha). El contenido va a ras del borde y scrollea en horizontal si no entra.
export default function TableCard({
  title,
  count,
  actions,
  toolbar,
  footer,
  className,
  bodyClassName,
  children,
}: {
  title?: ReactNode;
  count?: number;
  actions?: ReactNode;
  /** Fila extra debajo del título (filtros, selección). */
  toolbar?: ReactNode;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-card", className)}>
      {(title || actions) && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2">
          {title && (
            <h2 className="text-[15px] font-semibold text-slate-900">
              {title}
              {count !== undefined && <span className="ml-1 font-normal tabular-nums text-slate-500">({count})</span>}
            </h2>
          )}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {toolbar && <div className="border-b border-slate-200 px-4 py-3">{toolbar}</div>}
      <div className={cn("overflow-x-auto", bodyClassName)}>{children}</div>
      {footer && <div className="border-t border-slate-200 px-4">{footer}</div>}
    </section>
  );
}
