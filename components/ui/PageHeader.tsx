import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { eyebrowClass } from "@/lib/ui";
import InfoTip from "./InfoTip";

export type Crumb = { label: ReactNode; href?: string };

// Cabecera de página Fiori (Dynamic Page Header): banda blanca de borde a borde del área de trabajo, con migas,
// título + estado, acciones a la derecha (1 primaria + secundarias) y pestañas opcionales pegadas abajo.
// Va como PRIMER elemento de la página: se sube sobre el relleno superior del área de trabajo (-mt-6).
// `description` es para datos (conteos, "Pedida por…"), no para explicar la pantalla: una aclaración va en `info`.
export default function PageHeader({
  title,
  eyebrow,
  breadcrumbs,
  status,
  description,
  info,
  actions,
  content,
  tabs,
  className,
}: {
  title: ReactNode;
  /** Rótulo chico sobre el título (si no hay migas). */
  eyebrow?: ReactNode;
  /** Migas de pan: la última es la página actual (sin enlace). */
  breadcrumbs?: Crumb[];
  /** Insignia de estado al lado del título. */
  status?: ReactNode;
  description?: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
  /** Contenido de cabecera (datos clave, recorrido): página de objeto Fiori. */
  content?: ReactNode;
  /** Pestañas de la página: van al pie de la banda, con su línea inferior. */
  tabs?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("page-band -mt-6 mb-6 pt-4", tabs ? "pb-0" : "pb-4", className)}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav aria-label="Ruta" className="mb-1.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-slate-500">
          {breadcrumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden="true" className="text-slate-300">/</span>}
              {c.href ? (
                <Link href={c.href} className="text-primary hover:text-primary-hover hover:underline">
                  {c.label}
                </Link>
              ) : (
                <span aria-current={i === breadcrumbs.length - 1 ? "page" : undefined}>{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      ) : (
        eyebrow && <p className={cn(eyebrowClass, "mb-1 [overflow-wrap:anywhere]")}>{eyebrow}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-balance text-xl font-bold leading-tight text-slate-900 [overflow-wrap:anywhere]">{title}</h1>
            {status}
            {info && <InfoTip>{info}</InfoTip>}
          </div>
          {description && <p className="mt-1 text-pretty text-[13px] text-slate-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {content && <div className="mt-4">{content}</div>}
      {tabs && <div className="mt-3">{tabs}</div>}
    </header>
  );
}
