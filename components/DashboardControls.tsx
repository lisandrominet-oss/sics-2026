"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { sortOptionsFor, type UserRole } from "@/lib/constants";
import { startNavProgress } from "@/lib/navProgress";
import { IconSearch } from "@/components/icons";
import Button from "@/components/ui/Button";
import ObraItemPicker from "@/components/obras/ObraItemPicker";
import { PROJECT_TALLER } from "@/lib/constants";

export default function DashboardControls({
  defaultQuery,
  sort,
  dir,
  role,
  projects = [],
  projectId = "",
  itemId = null,
}: {
  defaultQuery: string;
  sort: string;
  dir: "asc" | "desc";
  role: UserRole;
  projects?: { id: string; name: string }[];
  /** Filtro por proyecto ("" = todos; PROJECT_TALLER = sin proyecto). */
  projectId?: string;
  /** Filtro por ítem de obra (incluye lo que cuelga de él). */
  itemId?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(defaultQuery);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  // Último texto que este mismo componente mandó a la URL: distingue "volvió el servidor con lo que escribí"
  // de "la URL cambió por otro lado" (pestaña de filtro, botón Atrás), caso en que el input se resincroniza.
  const lastPushedRef = useRef(defaultQuery);

  useEffect(() => {
    if (defaultQuery !== lastPushedRef.current) {
      lastPushedRef.current = defaultQuery;
      setQuery(defaultQuery);
    }
  }, [defaultQuery]);

  function pushParams(updates: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    // Buscar, ordenar o filtrar cambia la lista: siempre se vuelve a la página 1.
    params.delete("pagina");
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === "") {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }
    startNavProgress();
    router.push(`${pathname}?${params.toString()}`);
  }

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      if (query !== defaultQuery) {
        lastPushedRef.current = query;
        pushParams({ q: query || null });
      }
    }, 350);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <div className="relative min-w-[min(12rem,100%)] flex-1">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por código, asunto o artículo…"
          className="min-h-11 w-full rounded-lg border border-slate-300 bg-surface py-1.5 pl-9 pr-3 text-sm sm:min-h-8 transition-colors hover:border-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </div>

      {projects.length > 0 && (
        <select
          value={projectId}
          onChange={(e) => pushParams({ proyecto: e.target.value || null, item: null })}
          aria-label="Filtrar por proyecto"
          className="min-h-11 max-w-full rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-sm text-slate-700 sm:min-h-8 sm:max-w-[12rem] transition-colors hover:border-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        >
          <option value="">Todos los proyectos</option>
          <option value={PROJECT_TALLER}>Taller (sin proyecto)</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      {projectId && projectId !== PROJECT_TALLER && (
        <ObraItemPicker variant="filter" projectId={projectId} value={itemId} onChange={(id) => pushParams({ item: id })} />
      )}

      <select
        value={sort}
        onChange={(e) => pushParams({ sort: e.target.value })}
        aria-label="Ordenar por"
        title="Ordenar por"
        className="min-h-11 rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-sm text-slate-700 sm:min-h-8 transition-colors hover:border-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
      >
        {sortOptionsFor(role).map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      <Button
        variant="secondary"
        className="px-3"
        onClick={() => pushParams({ dir: dir === "asc" ? "desc" : "asc" })}
        title={dir === "asc" ? "Orden ascendente" : "Orden descendente"}
        aria-label={dir === "asc" ? "Orden ascendente (cambiar a descendente)" : "Orden descendente (cambiar a ascendente)"}
      >
        <span aria-hidden="true">{dir === "asc" ? "↑" : "↓"}</span>
      </Button>
    </div>
  );
}
