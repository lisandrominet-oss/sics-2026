import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { numClass } from "@/lib/ui";

/** Páginas a mostrar: la primera, la última y las vecinas de la actual; "…" donde hay salto. */
function pageList(page: number, last: number): (number | "…")[] {
  const pages = new Set([1, last, page - 1, page, page + 1].filter((p) => p >= 1 && p <= last));
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("…");
    out.push(p);
  });
  return out;
}

type Target = { hrefFor?: (page: number) => string; onPage?: (page: number) => void };

/** Un destino de página: link si hay URL, botón si se resuelve en el cliente. */
function PageLink({
  target,
  to,
  className,
  rel,
  children,
  ...aria
}: {
  target: Target;
  to: number;
  className: string;
  rel?: string;
  children: React.ReactNode;
  "aria-current"?: "page";
  "aria-label"?: string;
}) {
  if (target.onPage) {
    const onPage = target.onPage;
    return (
      <button type="button" onClick={() => onPage(to)} className={className} {...aria}>
        {children}
      </button>
    );
  }
  return (
    <Link href={target.hrefFor!(to)} className={className} rel={rel} {...aria}>
      {children}
    </Link>
  );
}

/**
 * Paginado. Con `hrefFor` va por links (server component): cada página es una URL, así Atrás y compartir funcionan.
 * Con `onPage` (desde un componente de cliente) usa botones y no recarga la página.
 * No se dibuja si todo entra en una página.
 */
export default function Pagination({
  page,
  pageSize,
  total,
  hrefFor,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
} & ({ hrefFor: (page: number) => string; onPage?: never } | { onPage: (page: number) => void; hrefFor?: never })) {
  const target = { hrefFor, onPage } as Target;
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const navClass = buttonClass({ variant: "secondary" });
  const disabledClass = buttonClass({ variant: "secondary", className: "pointer-events-none opacity-50" });

  return (
    <nav
      aria-label="Páginas"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-3 text-sm"
    >
      {/* Sin recarga, el lector de pantalla no se entera del cambio: se anuncia el rango. */}
      <p className={`text-slate-500 ${numClass}`} aria-live={onPage ? "polite" : undefined}>
        {from}–{to} de {total}
      </p>
      <div className="flex items-center gap-1.5">
        {page > 1 ? (
          <PageLink target={target} to={page - 1} className={navClass} rel="prev">
            Anterior
          </PageLink>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            Anterior
          </span>
        )}

        {/* Celular: solo "Página X de Y"; desde sm, los números. */}
        <span className={`px-2 text-slate-500 sm:hidden ${numClass}`}>
          Página {page} de {last}
        </span>
        <ul className="hidden items-center gap-1 sm:flex">
          {pageList(page, last).map((p, i) =>
            p === "…" ? (
              <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-slate-400">
                …
              </li>
            ) : (
              <li key={p}>
                <PageLink
                  target={target}
                  to={p}
                  aria-current={p === page ? "page" : undefined}
                  aria-label={`Página ${p}`}
                  className={`press flex min-h-8 min-w-8 items-center justify-center rounded-lg px-2 font-medium transition-colors duration-fast ease-out-expo ${numClass} ${
                    p === page ? "bg-primary-soft font-semibold text-primary" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {p}
                </PageLink>
              </li>
            )
          )}
        </ul>

        {page < last ? (
          <PageLink target={target} to={page + 1} className={navClass} rel="next">
            Siguiente
          </PageLink>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            Siguiente
          </span>
        )}
      </div>
    </nav>
  );
}
