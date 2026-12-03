"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { numClass } from "@/lib/ui";
import Card from "@/components/ui/Card";
import {
  IconCheck,
  IconLayers,
  IconPackage,
  IconPencil,
  IconPlusCircle,
  IconReceipt,
  IconTruck,
  IconX,
} from "@/components/icons";
import {
  EVENT_KIND_LABELS,
  STATUS_LABELS,
  formatDate,
  formatShortDateTime,
  type SicEventKind,
  type SicStatus,
} from "@/lib/constants";

export type HistorialEvento = {
  id: string;
  kind: string;
  to_status: SicStatus;
  note: string | null;
  actor: string;
  created_at: string;
};

const NEGATIVOS: SicStatus[] = ["rechazada_jefe", "rechazada_compras", "rechazada_gerencia", "anulada"];
// Cuántos eventos se ven sin desplegar: los últimos, que son los que importan para seguir la SIC.
const VISIBLES = 4;

function icono(ev: HistorialEvento): ReactNode {
  const c = "h-3.5 w-3.5";
  switch (ev.kind as SicEventKind) {
    case "creada":
      return <IconPlusCircle className={c} />;
    case "recepcion_parcial":
      return <IconTruck className={c} />;
    case "faltante":
      return <IconPackage className={c} />;
    case "monto":
      return <IconReceipt className={c} />;
    case "obra":
      return <IconLayers className={c} />;
    case "edicion":
      return <IconPencil className={c} />;
    default:
      return NEGATIVOS.includes(ev.to_status) ? <IconX className={c} /> : <IconCheck className={c} />;
  }
}

function titulo(ev: HistorialEvento) {
  if (ev.kind === "estado") return STATUS_LABELS[ev.to_status];
  return EVENT_KIND_LABELS[ev.kind as Exclude<SicEventKind, "estado">] ?? STATUS_LABELS[ev.to_status];
}

// La nota sin lo que ya dice el título (las RPC escriben textos fijos como "Recepción parcial registrada").
function nota(ev: HistorialEvento) {
  const n = ev.note?.trim();
  if (!n) return null;
  if (n === "Recepción parcial registrada" || n === "Editada por el solicitante") return null;
  const sinPrefijo = n
    .replace(/^Faltante del proveedor — /, "")
    .replace(/^Monto cargado\.?\s*/, "")
    .replace(/^Ítem de obra:\s*/, "");
  return sinPrefijo || null;
}

/** Historial de la SIC: un ícono por tipo de evento, quién y cuándo. Muestra los últimos y despliega el resto. */
export default function SicHistorial({ eventos }: { eventos: HistorialEvento[] }) {
  const [todos, setTodos] = useState(false);
  const visibles = todos ? eventos : eventos.slice(-VISIBLES);
  const ocultos = eventos.length - visibles.length;

  return (
    <Card padding="none" className="text-sm">
      <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
        <h2 className="text-sm font-semibold text-slate-900">Historial</h2>
        {ocultos > 0 && (
          <button
            type="button"
            onClick={() => setTodos(true)}
            className="-my-2 py-2 text-xs text-slate-500 hover:text-slate-900 max-sm:-my-3 max-sm:py-3"
          >
            Ver {ocultos} más
          </button>
        )}
      </div>
      <ol className="px-5 pb-4">
        {visibles.map((ev, i) => {
          const ultimo = i === visibles.length - 1;
          const texto = nota(ev);
          return (
            <li key={ev.id} className="relative flex gap-3 pb-3 last:pb-0">
              {!ultimo && <span aria-hidden="true" className="absolute left-[11px] top-7 h-[calc(100%-1.5rem)] w-px bg-slate-200" />}
              <span
                aria-hidden="true"
                className={cn(
                  "relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                  ultimo
                    ? "bg-primary text-on-primary"
                    : ev.kind === "estado" && NEGATIVOS.includes(ev.to_status)
                      ? "bg-red-100 text-red-700"
                      : "bg-slate-100 text-slate-500"
                )}
              >
                {icono(ev)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium text-slate-900">{titulo(ev)}</p>
                  <time dateTime={ev.created_at} title={formatDate(ev.created_at)} className={cn(numClass, "shrink-0 text-xs text-slate-500")}>
                    {formatShortDateTime(ev.created_at)}
                  </time>
                </div>
                <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{ev.actor}</p>
                {texto && <p className="mt-1 whitespace-pre-line text-[13px] text-slate-700 [overflow-wrap:anywhere]">{texto}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
