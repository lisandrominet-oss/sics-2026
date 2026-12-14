"use client";

// Tabla de artículos del detalle de SIC, de a `pageSize` filas. Las filas se arman en el servidor y acá solo se
// elige cuáles mostrar: cambiar de página no recarga, así el borrador de la adjudicación (casillas y OC, que vive
// en AwardProvider) se conserva entre páginas.

import { useRef, useState } from "react";
import Pagination from "@/components/ui/Pagination";

export default function PagedItemsTable({
  head,
  rows,
  pageSize,
  tableClassName,
}: {
  head: React.ReactNode;
  rows: React.ReactNode[];
  pageSize: number;
  tableClassName: string;
}) {
  const [page, setPage] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  // Si la SIC se quedó con menos artículos (tras una acción), no quedarse en una página vacía.
  const current = Math.min(page, last);

  const goTo = (p: number) => {
    setPage(p);
    // Volver al inicio de la tabla para no quedar mirando el pie; scroll-mt deja libre la barra superior sticky.
    // Solo si el inicio quedó arriba o tapado por la barra (~64 px); si ya se ve, no se mueve nada.
    const top = ref.current?.getBoundingClientRect().top ?? 0;
    if (top < 64) ref.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div ref={ref} className="scroll-mt-20">
      <div className="overflow-x-auto">
        <table className={tableClassName}>
          {head}
          <tbody>{rows.slice((current - 1) * pageSize, current * pageSize)}</tbody>
        </table>
      </div>
      <div className="px-4">
        <Pagination page={current} pageSize={pageSize} total={rows.length} onPage={goTo} />
      </div>
    </div>
  );
}
