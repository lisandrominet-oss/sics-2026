"use client";

import { useState } from "react";
import Link from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import Button, { buttonClass } from "@/components/ui/Button";
import { notify } from "@/lib/notify";
import { RecorridoTira } from "@/components/ui/Recorrido";
import { PENDING_STATUSES_BY_ROLE } from "@/lib/pendingSics";
import { NO_DEADLINE_STATUSES, deadlineText } from "@/lib/plazo";
import { colDividerClass, numClass } from "@/lib/ui";
import { createClient } from "@/lib/supabase/client";
import { downloadSicsXlsx, type SicExportRow } from "@/lib/exportSics";
import { fetchNodePaths } from "@/lib/obras";
import {
  CAN_CREATE_SIC,
  CAN_SEE_AMOUNTS,
  STATUS_LABELS,
  daysUntilSqlDate,
  formatAmount,
  formatDate,
  formatSqlDate,
  type SicStatus,
  type UserRole,
} from "@/lib/constants";

export type SicRow = {
  id: string;
  code: string;
  subject: string;
  status: SicStatus;
  currency: "ARS" | "USD";
  // Solo llega para quien puede ver montos (ver CAN_SEE_AMOUNTS); para el resto la consulta ni lo pide.
  finance?: { final_amount: number | null } | null;
  updated_at: string;
  needed_by_date: string | null;
  department: string | null;
  on_behalf_of: string | null;
  purchase_type: string;
  plant_id: string | null;
  plants: { name: string; prefix: string } | null;
  project_id: string | null;
  project_node_id: string | null;
  project: { name: string } | null;
  project_node: { code: string; name: string } | null;
  requester: { full_name: string | null; email: string } | null;
};

// Marca visual de "esto te espera a vos" (borde amarillo y "Revisar"). Es conservadora a propósito: el filtro
// "Pendientes de mi acción" del Tablero (lib/pendingSics) es la fuente de verdad; acá solo se marcan los casos sin ambigüedad.
// El jefe solo aprueba las de su área (con "Ver todas las SIC" lee también las de otras áreas).
function needsMyAction(role: UserRole, status: SicStatus, isMyPlant: boolean) {
  if (role === "area") return status === "pendiente_aprobacion_jefe" && isMyPlant;
  if (role === "gerencia") return status === "pendiente_aprobacion_gerencia";
  if (role === "compras") return (PENDING_STATUSES_BY_ROLE.compras ?? []).includes(status);
  return false;
}

export default function SicsList({
  sics,
  role,
  plantId,
  canSeeAllSics,
}: {
  sics: SicRow[];
  role: UserRole;
  plantId: string | null;
  // Permiso "Ver todas las SIC": también ve montos aunque su rol no los vea.
  canSeeAllSics: boolean;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const canExport = role === "compras" || role === "admin";
  const showAmount = CAN_SEE_AMOUNTS.includes(role) || canSeeAllSics;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleExport() {
    if (selected.size === 0) return;
    setExporting(true);
    try {
      const supabase = createClient();
      const ids = Array.from(selected);
      const { data: items, error: itemsError } = await supabase
        .from("sic_items")
        .select("sic_id, description, quantity, cancelled_quantity, specs, order:sic_orders(po_number, provider:providers(name))")
        .in("sic_id", ids)
        .eq("review_status", "activo")
        .order("position", { ascending: true });

      if (itemsError) {
        notify.error("No se pudo exportar", itemsError.message);
        return;
      }

      const chosen = sics.filter((s) => selected.has(s.id));
      const nodePaths = await fetchNodePaths(
        supabase,
        chosen.map((s) => s.project_node_id).filter((id): id is string => !!id)
      );

      const rows: SicExportRow[] = [];
      for (const sic of chosen) {
        const node = sic.project_node_id ? nodePaths.get(sic.project_node_id) : undefined;
        const sicItems = (items ?? []).filter((it) => it.sic_id === sic.id);
        for (const it of sicItems) {
          rows.push({
            codigo: sic.code,
            asunto: sic.subject,
            planta: sic.plants ? `${sic.plants.name} (${sic.plants.prefix})` : "-",
            proyecto: sic.project?.name ?? "-",
            itemObra: node?.label ?? (sic.project_id ? "General del proyecto" : "-"),
            rutaWbs: node?.path ?? "",
            solicitante: sic.requester?.full_name ?? sic.requester?.email ?? "-",
            area: sic.department ?? "-",
            fechaNecesaria: sic.needed_by_date ? formatSqlDate(sic.needed_by_date) : "-",
            articulo: it.description,
            cantidad: it.quantity,
            noEntregado: it.cancelled_quantity,
            especificaciones: it.specs ?? "",
            proveedor: it.order?.provider?.name ?? "",
            oc: it.order?.po_number ?? "",
          });
        }
      }

      await downloadSicsXlsx(rows, `SICs_${new Date().toISOString().slice(0, 10)}.xlsx`);
      setSelected(new Set());
    } catch {
      notify.error("No se pudo exportar", "No se pudo generar el Excel. Revisá la conexión y probá de nuevo.");
    } finally {
      setExporting(false);
    }
  }

  // Una línea por SIC (tipo planilla): código, asunto, dónde está, monto y fecha límite. Los anchos incluyen el relleno de la celda.
  const cols = [canExport ? "3rem" : null, "13.25rem", "minmax(0,1fr)", "18.5rem", showAmount ? "8.5rem" : null, "7.5rem"]
    .filter(Boolean)
    .join(" ");
  // Celda de escritorio: relleno propio y línea vertical a la izquierda (salvo la primera), como en una tabla.
  const cell = (first: boolean, extra = "") =>
    `hidden min-w-0 items-center xl:flex xl:px-3 xl:py-1.5 xl:last:pr-4 ${first ? "xl:pl-4" : colDividerClass} ${extra}`;

  return (
    <div>
      {canExport && selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-primary-soft px-4 py-2.5">
          <p className="text-sm text-slate-700">
            {selected.size === 1 ? "1 SIC seleccionada" : `${selected.size} SIC seleccionadas`}
          </p>
          <div className="flex items-center gap-3">
            <Button variant="secondary" onClick={handleExport} loading={exporting}>
              {exporting ? "Generando…" : "Exportar a Excel"}
            </Button>
          </div>
        </div>
      )}
      <div>
        {/* Encabezado: solo en pantallas anchas (en celular y tablet cada fila se arma en bloque). */}
        {sics.length > 0 && (
          <div
            style={{ "--cols": cols } as React.CSSProperties}
            className="hidden min-h-8 border-b border-slate-200 bg-slate-100 text-xs font-medium text-slate-600 xl:grid xl:[grid-template-columns:var(--cols)]"
          >
            {canExport && <span className={cell(true)} />}
            <span className={cell(!canExport)}>Código</span>
            <span className={cell(false)}>Asunto</span>
            <span className={cell(false)}>Dónde está</span>
            {showAmount && <span className={cell(false, "justify-end")}>Monto</span>}
            <span className={cell(false)}>Fecha límite</span>
          </div>
        )}
        <ul>
          {sics.map((sic, index) => {
            const exportable = canExport;
            // Sin área (admin con "Ver como") se marca como antes: no hay área con qué comparar.
            const pending = needsMyAction(role, sic.status, !plantId || sic.plant_id === plantId);
            const days = sic.needed_by_date && !NO_DEADLINE_STATUSES.includes(sic.status) ? daysUntilSqlDate(sic.needed_by_date) : null;
            const urgent = days !== null && (days < 0 || (pending && days <= 2));
            const requesterName = sic.requester?.full_name ?? sic.requester?.email ?? null;
            const amount = showAmount ? formatAmount(sic.finance?.final_amount ?? null, sic.currency) : null;
            // Lo que no entra en la fila de una línea queda en el tooltip de la fila (y completo en el detalle de la SIC).
            const tooltip = [
              sic.subject,
              `Estado: ${STATUS_LABELS[sic.status]}`,
              days !== null && `Fecha límite: ${formatSqlDate(sic.needed_by_date!)} (${deadlineText(days).toLowerCase()})`,
              requesterName && `Solicitante: ${[requesterName, sic.department].filter(Boolean).join(" · ")}`,
              sic.on_behalf_of && `A pedido de: ${sic.on_behalf_of}`,
              sic.purchase_type === "directa" && "Compra directa",
              sic.purchase_type === "cuenta_corriente" && "Cuenta corriente",
              sic.purchase_type === "mixta" && "Varias modalidades (cotización, cuenta corriente o compra directa)",
              sic.project_node && `Ítem de obra: ${sic.project_node.code} · ${sic.project_node.name}`,
              `Actualizada ${formatDate(sic.updated_at)}`,
            ]
              .filter(Boolean)
              .join("\n");
            const dot = pending && <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-attention" />;
            const needed = sic.needed_by_date && (
              <span className={`${numClass} ${urgent ? "font-medium text-amber-800" : "text-slate-700"}`}>
                {formatSqlDate(sic.needed_by_date)}
              </span>
            );
            const checkbox = exportable && (
              <input
                type="checkbox"
                checked={selected.has(sic.id)}
                onChange={() => toggle(sic.id)}
                className="relative z-10 h-4 w-4 shrink-0 rounded border-slate-300 accent-slate-900"
                aria-label={`Seleccionar ${sic.code} para exportar`}
              />
            );
            return (
              <li
                key={sic.id}
                style={{ animationDelay: `${Math.min(index, 5) * 30}ms`, "--cols": cols } as React.CSSProperties}
                className={`relative animate-row-in border-b border-slate-200 px-4 py-2.5 text-[13px] transition-colors last:border-b-0 hover:bg-slate-50 xl:grid xl:min-h-8 xl:text-xs xl:p-0 xl:[grid-template-columns:var(--cols)] ${
                  pending ? "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-attention before:content-['']" : ""
                }`}
              >
                {/* El enlace cubre toda la fila; su title muestra lo que no entra en una línea. */}
                <Link
                  href={`/sic/${sic.id}`}
                  prefetch={false}
                  title={tooltip}
                  aria-label={`Abrir ${sic.code}: ${sic.subject}`}
                  className="absolute inset-0 z-0 focus-visible:outline-offset-[-2px]"
                />

                {/* Celular y tablet: bloque compacto de tres líneas. */}
                <div className="flex gap-3 xl:hidden">
                  {checkbox}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <p className={`flex min-w-0 items-center gap-1.5 font-medium text-slate-900 ${numClass}`}>
                        <span className="truncate">{sic.code}</span>
                        {dot}
                        {pending && <span className="sr-only"> (espera tu acción)</span>}
                      </p>
                      <span className="shrink-0">
                        {sic.needed_by_date && <span className="sr-only">Fecha límite: </span>}
                        {needed}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-slate-900">{sic.subject}</p>
                    <div className="mt-1 flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <RecorridoTira status={sic.status} />
                        <span className="truncate text-slate-500">{STATUS_LABELS[sic.status]}</span>
                      </span>
                      {amount && <span className={`shrink-0 text-slate-700 ${numClass}`}>{amount}</span>}
                    </div>
                  </div>
                </div>

                {/* Escritorio ancho: una fila de planilla. */}
                {canExport && <span className={cell(true)}>{checkbox}</span>}
                <p className={cell(!canExport, `gap-1.5 font-medium text-slate-900 ${numClass}`)}>
                  <span className="truncate">{sic.code}</span>
                  {dot}
                  {pending && <span className="sr-only"> (espera tu acción)</span>}
                </p>
                <p className={cell(false, "text-slate-900")}>
                  <span className="truncate">{sic.subject}</span>
                </p>
                <p className={cell(false, "gap-2")}>
                  <RecorridoTira status={sic.status} />
                  <span className="truncate text-slate-600">{STATUS_LABELS[sic.status]}</span>
                </p>
                {showAmount && <p className={cell(false, `justify-end text-slate-700 ${numClass}`)}>{amount}</p>}
                <p className={cell(false)}>{needed}</p>
              </li>
            );
          })}
          {sics.length === 0 && (
            <li>
              <EmptyState
                title="No hay solicitudes para mostrar"
                className="!px-4"
                action={
                  CAN_CREATE_SIC.includes(role) ? (
                    <Link href="/sic/nueva" className={buttonClass()}>
                      Crear una SIC
                    </Link>
                  ) : undefined
                }
              />
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
