import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import InfoTip from "./InfoTip";

type Props = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  /** Relleno interior. `none` para tarjetas que contienen tablas o listas a ras del borde. */
  padding?: "none" | "md" | "lg";
  /** Borde reforzado (tarjetas destacadas, como los totales del Tablero). */
  elevated?: boolean;
  /** Resalta borde y fondo al pasar el mouse (para tarjetas clicables). */
  interactive?: boolean;
  /** Título opcional de la sección. */
  title?: ReactNode;
  /** Aclaración detrás del ícono (i), al lado del título. */
  info?: ReactNode;
};

const PADDING = { none: "", md: "p-5", lg: "p-6" } as const;

/** Clases de una tarjeta, para usarla en elementos que no son un <div> (por ejemplo un <form> o <section>). */
export function cardClass({
  padding = "md",
  elevated = false,
  className,
}: {
  padding?: keyof typeof PADDING;
  elevated?: boolean;
  className?: string;
} = {}) {
  // Fiori: superficie blanca, borde sutil, radio 12 px y sombra muy suave.
  return cn("rounded-xl border bg-surface shadow-card", elevated ? "border-slate-300" : "border-slate-200", PADDING[padding], className);
}

export default function Card({
  padding = "md",
  elevated = false,
  interactive = false,
  title,
  info,
  className,
  children,
  ...rest
}: Props) {
  return (
    <div
      className={cn(
        cardClass({ padding, elevated }),
        interactive &&
          "cursor-pointer transition-colors duration-base hover:border-primary/60",
        className
      )}
      {...rest}
    >
      {title &&
        (info ? (
          <div className="flex items-center gap-2">
            <h2 className="text-balance text-base font-semibold text-slate-900">{title}</h2>
            <InfoTip>{info}</InfoTip>
          </div>
        ) : (
          <h2 className="text-balance text-base font-semibold text-slate-900">{title}</h2>
        ))}
      {title ? <div className="mt-3">{children}</div> : children}
    </div>
  );
}
