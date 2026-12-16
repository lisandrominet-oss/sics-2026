import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import SicActions from "@/components/SicActions";
import { PURCHASE_TYPE_LABEL, orderLabel, type PurchaseType, type SicOrder } from "@/lib/sicOrders";
import PagedItemsTable from "@/components/PagedItemsTable";
import { AwardBulkBar, AwardOrderTd, AwardOrderTh, AwardProvider, AwardSelectAllTh, AwardSelectTd } from "@/components/SicAward";
import FilePreview from "@/components/FilePreview";
import ExportSicButton from "@/components/ExportSicButton";
import { IconFileText, IconReceipt } from "@/components/icons";
import Avance from "@/components/ui/Avance";
import SicHistorial, { type HistorialEvento } from "@/components/SicHistorial";
import SicChat from "@/components/SicChat";
import {
  CAN_SEE_AMOUNTS,
  FILE_TYPE_LABELS,
  REQUESTER_EDITABLE_STATUSES,
  STATUS_LABELS,
  daysUntilSqlDate,
  effectiveRole,
  formatAmount,
  formatSqlDate,
  type SicFileType,
  type SicStatus,
} from "@/lib/constants";
import type { SicExportRow } from "@/lib/exportSics";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import { cardClass } from "@/components/ui/Card";
import StatusBadge from "@/components/StatusBadge";
import EmptyState from "@/components/ui/EmptyState";
import { cn } from "@/lib/cn";
import { colDividerClass, eyebrowClass, numClass, tableClass, tdClass, thClass, theadClass, trClass } from "@/lib/ui";
import { NO_DEADLINE_STATUSES, deadlineText } from "@/lib/plazo";
import { RecorridoPasos, textoRecorrido } from "@/components/ui/Recorrido";
import { recorridoDe } from "@/lib/recorrido";
import { nodePathFromAncestors, type NodePath } from "@/lib/obras";
import SicObraItem from "@/components/obras/SicObraItem";
import { hasModule } from "@/lib/modules";

export const dynamic = "force-dynamic";

// Estado de cada OC: pendiente (sin emitir), emitida (esperando entrega), recibida y anulada (el faltante cubrió todo).
const ORDER_STATUS: Record<SicOrder["status"], { label: string; tone: "neutral" | "info" | "success" | "muted" }> = {
  pendiente: { label: "Sin emitir", tone: "neutral" },
  emitida: { label: "Emitida", tone: "info" },
  recibida: { label: "Recibida", tone: "success" },
  anulada: { label: "Anulada", tone: "muted" },
};
export const revalidate = 0;

// SIC terminada: las consultas quedan como registro (la base rechaza mensajes nuevos con la misma lista).
const CHAT_CLOSED_STATUSES: SicStatus[] = ["cerrada", "anulada", "rechazada_jefe", "rechazada_compras", "rechazada_gerencia"];

// La unidad no tiene columna propia en `sic_items`: al importar se guarda al principio de las especificaciones
// ("Unidad: kg" o "Unidad: kg · resto", ver lib/importItems.ts). Acá se separa para mostrarla en su columna.
function splitUnit(specs: string | null): { unit: string | null; rest: string | null } {
  const m = specs?.match(/^Unidad: ([^·]*?)(?: · ([\s\S]*))?$/);
  if (!m) return { unit: null, rest: specs };
  return { unit: m[1].trim() || null, rest: m[2]?.trim() || null };
}

export default async function SicDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { editar?: string };
}) {
  const profile = await getCurrentProfile();
  if (!profile || !profile.role) redirect("/login");
  const role = effectiveRole(profile)!;

  const supabase = createClient();
  // Quién puede necesitar can_manage_obras (Ingeniería: área u operativo con planta). No depende de la SIC,
  // así que va en la primera ronda; se usa abajo con la misma condición de siempre.
  const mayManageObras = (role === "area" || role === "operativo") && !!profile.plant_id;

  // Carga en dos rondas para no encadenar viajes a Supabase: primero todo lo que solo necesita el id de la SIC
  // (la SIC trae además el conteo del plan de su proyecto y su ítem de obra con la ruta de ancestros);
  // después, en paralelo, lo que depende de lo leído (URLs firmadas, SIC de origen, ancestros, catálogo).
  const [
    { data: sic, error: sicError },
    { data: events },
    { data: files },
    { data: items },
    { data: projects },
    { data: ccProviders },
    { data: children },
    { data: finance },
    { data: orderRows },
    { data: orderFinance },
    { data: orderProviders },
    { data: thresholdSetting },
    { data: canManageObras },
    { data: messages },
    { data: messagesRead },
  ] = await Promise.all([
    supabase
      .from("sics")
      .select(
        "*, plants(name, prefix), project:projects(id, name, project_nodes(count)), project_node:project_nodes(id, code, name, path), provider:providers(name), requester:profiles!sics_requester_id_fkey(full_name, email, department)"
      )
      .eq("id", params.id)
      .maybeSingle(),
    supabase
      .from("sic_events")
      .select("*, actor:profiles(full_name)")
      .eq("sic_id", params.id)
      .order("created_at", { ascending: true }),
    supabase.from("sic_files").select("*").eq("sic_id", params.id).order("created_at", { ascending: true }),
    supabase.from("sic_items").select("*").eq("sic_id", params.id).order("position", { ascending: true }),
    supabase.from("projects").select("id, name").eq("active", true).order("name"),
    // Solo Compras/admin pueden leer proveedores; para el resto las listas llegan vacías.
    supabase.from("providers").select("id, name, has_current_account").eq("active", true).order("name"),
    supabase.from("sics").select("id, code, status").eq("parent_sic_id", params.id).order("created_at", { ascending: true }),
    // El monto vive en sic_finance: la base solo lo entrega a Compras, Gerencia, admin, el jefe del área y,
    // mientras valida técnicamente, al solicitante. Para el resto llega null.
    supabase.from("sic_finance").select("final_amount, approved_amount").eq("sic_id", params.id).maybeSingle(),
    // Órdenes de compra (una por proveedor). Sus montos siguen la regla de sic_finance;
    // el nombre del proveedor lo da una función (lo ven Compras, Gerencia, el jefe del área y Pañol; el operativo no).
    supabase.from("sic_orders").select("id, position, provider_id, po_number, status, is_service, purchase_type").eq("sic_id", params.id).order("position"),
    supabase.from("sic_order_finance").select("order_id, amount, approved_amount").eq("sic_id", params.id),
    supabase.rpc("sic_order_providers", { p_sic_id: params.id }),
    // Tope de Gerencia: solo Compras, Gerencia y admin lo leen (aviso "Pasa a Gerencia" al adjudicar).
    supabase.from("app_settings").select("value").eq("key", "gerencia_approval_threshold_ars").maybeSingle(),
    mayManageObras ? supabase.rpc("can_manage_obras") : Promise.resolve({ data: null }),
    // Consultas (chat): la función trae el nombre del autor, que el operativo no puede leer de profiles.
    supabase.rpc("get_sic_messages", { p_sic_id: params.id }),
    supabase.from("sic_message_reads").select("last_read_at").eq("sic_id", params.id).eq("profile_id", profile.id).maybeSingle(),
  ]);

  if (sicError) throw new Error(sicError.message);
  if (!sic) notFound();

  const requester = sic.requester as { full_name: string | null; email: string; department: string | null } | null;
  const plant = sic.plants as { name: string; prefix: string } | null;
  const projectRow = sic.project as { id: string; name: string; project_nodes: { count: number }[] } | null;
  const project = projectRow ? { id: projectRow.id, name: projectRow.name } : null;
  const provider = sic.provider as { name: string } | null;
  const projectNode = sic.project_node as { id: string; code: string; name: string; path: string[] } | null;
  const isRequester = sic.requester_id === profile.id;

  // El formulario de corrección de artículos necesita ancho: en ese estado la pantalla vuelve a una sola columna.
  // Antes de que Compras la acepte, "Editar solicitud" (?editar=1) abre el mismo formulario.
  const editing =
    searchParams.editar === "1" &&
    sic.status !== "en_observacion" &&
    REQUESTER_EDITABLE_STATUSES.includes(sic.status) &&
    (role === "admin" || isRequester);
  const stacked = editing || (sic.status === "en_observacion" && (role === "admin" || isRequester));

  // Segunda ronda, todo junto: una sola llamada firma todos los archivos (antes, una por archivo).
  const ancestorIds = projectNode ? projectNode.path.filter((id) => id !== projectNode.id) : [];
  const [signedUrls, { data: parentSic }, { data: nodeAncestors }, { data: catalogRows }] = await Promise.all([
    (files ?? []).length > 0
      ? supabase.storage.from("sic-files").createSignedUrls((files ?? []).map((f) => f.storage_path), 300)
      : Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[] }),
    // La SIC de origen va en consulta aparte: PostgREST no resuelve el embed de una FK autorreferenciada por nombre de constraint (PGRST200).
    sic.parent_sic_id
      ? supabase.from("sics").select("id, code").eq("id", sic.parent_sic_id).maybeSingle()
      : Promise.resolve({ data: null }),
    ancestorIds.length > 0
      ? supabase.from("project_nodes").select("id, code, name").in("id", ancestorIds)
      : Promise.resolve({ data: [] as { id: string; code: string; name: string }[] }),
    // Sugerencias del campo Artículo: solo se piden cuando se muestra el formulario de corrección.
    stacked
      ? supabase.from("item_catalog").select("name").eq("active", true).order("uses_count", { ascending: false }).order("name").limit(1000)
      : Promise.resolve({ data: [] as { name: string }[] }),
  ]);
  const urlByPath = new Map((signedUrls.data ?? []).map((s) => [s.path, s.signedUrl || null]));
  const filesWithUrls = (files ?? []).map((f) => ({ ...f, url: urlByPath.get(f.storage_path) ?? null }));
  const catalogNames = (catalogRows ?? []).map((c) => c.name);

  const orders: SicOrder[] = (orderRows ?? []).map((o) => {
    const f = (orderFinance ?? []).find((x) => x.order_id === o.id);
    return {
      id: o.id,
      position: o.position,
      providerId: o.provider_id,
      providerName: (orderProviders ?? []).find((x) => x.order_id === o.id)?.provider_name ?? null,
      poNumber: o.po_number,
      status: o.status as SicOrder["status"],
      purchaseType: o.purchase_type as PurchaseType,
      isService: o.is_service,
      amount: f?.amount ?? null,
      approvedAmount: f?.approved_amount ?? null,
    };
  });
  const gerenciaThreshold = thresholdSetting ? Number(thresholdSetting.value) : null;
  const finalAmount = finance?.final_amount ?? null;
  // Monto aprobado original: solo existe si Compras registró un faltante del proveedor y bajó el total.
  const approvedAmount = finance?.approved_amount ?? null;

  const activeItems = (items ?? []).filter((it) => it.review_status === "activo");
  const rejectedCount = (items ?? []).length - activeItems.length;
  // Con varias OC, cada artículo muestra a qué proveedor se adjudicó (desde que la cotización se envía).
  const liveOrders = orders.filter((o) => o.status !== "anulada");
  const multiOrder = liveOrders.length > 1;
  const showOrdersPanel = sic.status !== "cotizando" && liveOrders.length > 0 && (multiOrder || liveOrders.some((o) => o.providerName || o.poNumber));
  const isMixed = sic.purchase_type === "mixta";
  const orderOf = (orderId: string | null) => orders.find((o) => o.id === orderId) ?? null;
  const issuedCount = liveOrders.filter((o) => o.status !== "pendiente").length;
  // Columnas opcionales de la tabla de artículos: solo si algún artículo las usa.
  const showRefCol = (items ?? []).some(
    (it) => it.reference_link || filesWithUrls.some((f) => f.item_id === it.id && f.file_type === "referencia")
  );
  const showCertCol = (items ?? []).some((it) => it.requires_quality_cert);
  const showReceivedCol = activeItems.some((it) => it.received_quantity > 0 || it.cancelled_quantity > 0);
  // Celdas de la tabla de artículos alineadas arriba (las especificaciones pueden ocupar varias líneas).
  const itemTd = tdClass.replace("align-middle", "align-top");
  const isCurrentAccount = sic.purchase_type === "cuenta_corriente";
  const isDirect = sic.purchase_type === "directa";
  const activeProviders = (ccProviders ?? []) as { id: string; name: string; has_current_account: boolean }[];
  // Alta de proveedores desde la OC: la base la permite a quien tiene el módulo Proveedores.
  const canAddProviders = hasModule(profile, "proveedores");

  // Los roles con acceso ven la tarjeta aunque todavía no haya monto ("-"). El operativo solo mientras valida
  // técnicamente su propia SIC (la base se lo entrega solo entonces). Pañol nunca: así "Ver como" muestra lo que vería de verdad.
  const showAmount =
    CAN_SEE_AMOUNTS.includes(role) ||
    hasModule(profile, "ver-todas-sic") ||
    (role === "operativo" && isRequester && sic.status === "pendiente_validacion_tecnica" && finance !== null);
  const isAreaBoss = role === "area" && !!profile.plant_id && profile.plant_id === sic.plant_id;
  // Aviso "te toca aprobar": mantener junto con las condiciones de SicActions.renderStatusPanel (aprobación del jefe, validación técnica y Gerencia).
  const needsMyApproval =
    (sic.status === "pendiente_aprobacion_jefe" && (role === "admin" || isAreaBoss)) ||
    (sic.status === "pendiente_validacion_tecnica" && (role === "admin" || isRequester || isAreaBoss)) ||
    (sic.status === "pendiente_aprobacion_gerencia" && (role === "gerencia" || role === "admin"));

  // Adjudicación (Compras): en cotización, o directo desde "enviada". Los artículos se reparten en la tabla.
  const canAward = (role === "compras" || role === "admin") && (sic.status === "enviada" || sic.status === "cotizando") && !stacked;

  // Ítem de la obra: se muestra si la SIC tiene uno o si su proyecto tiene plan (para poder clasificarla).
  // El conteo del plan y la ruta del ítem ya llegaron en las dos rondas de arriba.
  let obraItem: NodePath | null = null;
  let projectHasPlan = false;
  let canChangeObraItem = false;
  if (project) {
    projectHasPlan = (projectRow?.project_nodes?.[0]?.count ?? 0) > 0;
    if (projectNode) obraItem = nodePathFromAncestors(projectNode, nodeAncestors ?? []);
    if (projectHasPlan) {
      // Mismo criterio que set_sic_project_node en la base: Ingeniería, solo las SIC de su área.
      const isAreaMember = mayManageObras && profile.plant_id === sic.plant_id;
      canChangeObraItem =
        role === "compras" ||
        role === "admin" ||
        (isRequester && REQUESTER_EDITABLE_STATUSES.includes(sic.status)) ||
        (isAreaMember && !!canManageObras);
    }
  }

  const requesterName = requester?.full_name ?? requester?.email ?? "-";
  const daysLeft = sic.needed_by_date && !NO_DEADLINE_STATUSES.includes(sic.status) ? daysUntilSqlDate(sic.needed_by_date) : null;
  const sicFiles = filesWithUrls.filter((f) => !f.item_id);

  // Rótulos del recorrido: quién la emitió, y "Tu turno" si la decisión de este tramo es del usuario. Solo datos ya cargados.
  const tramoActual = recorridoDe(sic.status);
  const detalleRecorrido: Partial<Record<number, string>> = { 0: requesterName };
  if (needsMyApproval && !tramoActual.fin) detalleRecorrido[tramoActual.tramo] = "Tu turno";

  const historial: HistorialEvento[] = (events ?? []).map((ev) => ({
    id: ev.id,
    kind: ev.kind,
    to_status: ev.to_status,
    note: ev.note,
    actor: (ev.actor as { full_name: string | null } | null)?.full_name ?? "Sistema",
    created_at: ev.created_at,
  }));

  const canExport = role === "compras" || role === "admin";
  const exportRows: SicExportRow[] = activeItems.map((it) => ({
    codigo: sic.code,
    asunto: sic.subject,
    planta: plant ? `${plant.name} (${plant.prefix})` : "-",
    proyecto: project?.name ?? "-",
    itemObra: obraItem?.label ?? (project ? "General del proyecto" : "-"),
    rutaWbs: obraItem?.path ?? "",
    solicitante: requester?.full_name ?? requester?.email ?? "-",
    area: sic.department ?? "-",
    fechaNecesaria: sic.needed_by_date ? formatSqlDate(sic.needed_by_date) : "-",
    articulo: it.description,
    cantidad: it.quantity,
    noEntregado: it.cancelled_quantity,
    especificaciones: it.specs ?? "",
    proveedor: orderOf(it.order_id)?.providerName ?? "",
    oc: orderOf(it.order_id)?.poNumber ?? "",
  }));

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Tablero", href: "/dashboard" },
          { label: <span className={numClass}>{sic.code}</span> },
        ]}
        title={sic.subject}
        status={<StatusBadge status={sic.status} />}
        description={[
          requesterName,
          sic.department,
          sic.on_behalf_of ? `para ${sic.on_behalf_of}` : null,
          project ? `Proyecto ${project.name}` : null,
          plant ? `${plant.name} (${plant.prefix})` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          canExport ? <ExportSicButton rows={exportRows} filename={`${sic.code}.xlsx`} label="Exportar a Excel" /> : undefined
        }
        content={
          <div className="space-y-5">
          <div className="flex flex-wrap gap-x-10 gap-y-4">
            {showAmount && (
              <div>
                <p className={eyebrowClass}>Monto final</p>
                <p className={`${numClass} mt-0.5 text-2xl font-medium tracking-tight text-slate-900`}>
                  {formatAmount(finalAmount, sic.currency)}
                </p>
                {approvedAmount !== null && approvedAmount !== finalAmount && !isCurrentAccount && (
                  <p className={`${numClass} mt-0.5 text-xs text-slate-500`}>
                    Aprobado {formatAmount(approvedAmount, sic.currency)}
                  </p>
                )}
              </div>
            )}
            {sic.is_service && (
              <div>
                <p className={eyebrowClass}>Tipo</p>
                <Badge tone="violet" size="sm" className="mt-1.5">
                  Servicio
                </Badge>
              </div>
            )}
            {showAmount && (isCurrentAccount || isDirect) && (
              <div className="min-w-0">
                <p className={eyebrowClass}>Proveedor</p>
                <p className="mt-1.5 text-base font-medium text-slate-800 [overflow-wrap:anywhere]">{provider?.name ?? "-"}</p>
                <Badge tone={isDirect ? "sky" : "violet"} size="sm" className="mt-1.5">
                  {isDirect ? "Compra directa" : "Cuenta corriente"}
                </Badge>
              </div>
            )}
            {showAmount && isMixed && (
              <div className="min-w-0">
                <p className={eyebrowClass}>Modalidad</p>
                <p className="mt-1.5 flex flex-wrap gap-1">
                  {Array.from(new Set(liveOrders.map((o) => o.purchaseType))).map((t) => (
                    <Badge key={t} tone="neutral" size="sm">
                      {PURCHASE_TYPE_LABEL[t]}
                    </Badge>
                  ))}
                </p>
              </div>
            )}
            <div>
              <p className={eyebrowClass}>Fecha límite</p>
              <p className={`${numClass} mt-1.5 flex items-center gap-2 text-base font-medium text-slate-800`}>
                {sic.needed_by_date ? formatSqlDate(sic.needed_by_date) : "—"}
                {daysLeft !== null && (
                  <span title={deadlineText(daysLeft)}>
                    <Badge tone={daysLeft < 0 ? "danger" : daysLeft <= 2 ? "warning" : "neutral"} size="sm">
                      {daysLeft === 0 ? "hoy" : daysLeft < 0 ? `−${-daysLeft} d` : `${daysLeft} d`}
                    </Badge>
                    <span className="sr-only">{deadlineText(daysLeft)}</span>
                  </span>
                )}
              </p>
            </div>
            <div className="min-w-0">
              <p className={eyebrowClass}>OC</p>
              <p className={`${numClass} mt-1.5 text-base [overflow-wrap:anywhere] ${sic.po_number ? "font-medium text-slate-800" : "text-slate-400"}`}>
                {sic.po_number ?? "—"}
                {!sic.po_number && <span className="sr-only">Sin emitir</span>}
              </p>
              {multiOrder && (
                <p className={`${numClass} mt-0.5 text-xs text-slate-500`}>
                  {issuedCount} de {liveOrders.length} emitidas
                </p>
              )}
            </div>
            {project && (projectHasPlan || obraItem) && (
              <div className="min-w-0 max-w-sm">
                <p className={eyebrowClass}>Ítem de obra</p>
                <SicObraItem
                  sicId={sic.id}
                  projectId={project.id}
                  nodeId={sic.project_node_id}
                  label={obraItem?.label ?? null}
                  path={obraItem?.path ?? ""}
                  canChange={canChangeObraItem && !editing}
                />
              </div>
            )}
          </div>
            <div>
              <RecorridoPasos status={sic.status} detalle={detalleRecorrido} />
              <p className="mt-3 text-sm text-slate-600 sm:hidden">
                {textoRecorrido(sic.status)}
                {needsMyApproval && !tramoActual.fin ? " · Tu turno" : ""}
              </p>
            </div>
          </div>
        }
      />

      {(parentSic || (children ?? []).length > 0) && (
        <div className="mb-4 rounded-xl border border-primary/30 bg-primary-soft p-4 text-sm text-slate-800">
          {parentSic && (
            <p>
              Desprendida de{" "}
              <Link href={`/sic/${parentSic.id}`} className="font-semibold underline">
                {parentSic.code}
              </Link>
              {sic.status === "en_observacion" ? ": estos artículos fueron observados en la revisión y se corrigen acá." : "."}
            </p>
          )}
          {(children ?? []).length > 0 && (
            <p>
              Artículos que pasaron a una SIC nueva:{" "}
              {(children ?? []).map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ", "}
                  <Link href={`/sic/${c.id}`} className="font-semibold underline">
                    {c.code}
                  </Link>{" "}
                  ({STATUS_LABELS[c.status]})
                </span>
              ))}
              .
            </p>
          )}
        </div>
      )}

      {/* Dos columnas en escritorio (contenido a la izquierda; estado, acciones y recorrido a la derecha).
          En celular se apila con el estado y las acciones primero. */}
      {/* grid-rows auto/1fr: la fila de acciones queda de su alto y el sobrante (si los artículos son largos) va abajo del Historial. */}
      {/* La clave reinicia el borrador cuando cambia el estado o las OC (aceptar, rehacer, validación devuelta). */}
      <AwardProvider
        key={`${sic.status}:${orders.map((o) => `${o.id}-${o.status}`).join(",")}`}
        enabled={canAward}
        startActive={sic.status === "cotizando"}
        items={activeItems.map((it) => ({ id: it.id, orderId: it.order_id }))}
        orders={orders}
        quoteFiles={(files ?? [])
          .filter((f) => f.file_type === "cotizacion" && !f.item_id)
          .map((f) => ({ id: f.id, orderId: f.order_id }))}
        providers={activeProviders}
        canAddProviders={canAddProviders}
        currentUserId={profile.id}
      >
      <div className={cn("grid grid-cols-1 items-start gap-4", !stacked && "lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[auto_1fr] lg:gap-x-6")}>
        <div className={cn("space-y-4 [&>*:empty]:hidden", !stacked && "lg:col-start-2 lg:row-start-1")}>
          <SicActions
            sicId={sic.id}
            status={sic.status}
            role={role}
            isRequester={isRequester}
            isAreaBoss={isAreaBoss}
            needsMyApproval={needsMyApproval}
            editing={editing}
            catalog={catalogNames}
            existingFiles={(files ?? [])
              .filter((f) => !f.item_id)
              .map((f) => ({
                id: f.id,
                file_type: f.file_type as SicFileType,
                storage_path: f.storage_path,
                file_name: f.file_name,
                order_id: f.order_id,
              }))}
            editData={{
              subject: sic.subject,
              projectId: sic.project_id,
              projectNodeId: sic.project_node_id,
              neededByDate: sic.needed_by_date,
              items: activeItems.map((it) => ({
                id: it.id,
                description: it.description,
                quantity: it.quantity,
                receivedQuantity: it.received_quantity,
                cancelledQuantity: it.cancelled_quantity,
                specs: it.specs,
                referenceLink: it.reference_link,
                existingFileName:
                  filesWithUrls.find((f) => f.item_id === it.id && f.file_type === "referencia")?.file_name ??
                  null,
                existingFileId: filesWithUrls.find((f) => f.item_id === it.id && f.file_type === "referencia")?.id ?? null,
                existingFilePath:
                  filesWithUrls.find((f) => f.item_id === it.id && f.file_type === "referencia")?.storage_path ?? null,
                reviewNote: it.review_note,
                requiresQualityCert: it.requires_quality_cert,
                orderId: it.order_id,
                certFiles: (files ?? [])
                  .filter((f) => f.item_id === it.id && f.file_type === "certificado_calidad")
                  .map((f) => ({
                    id: f.id,
                    file_type: f.file_type as SicFileType,
                    storage_path: f.storage_path,
                    file_name: f.file_name,
                  })),
              })),
            }}
            projects={projects ?? []}
            purchaseType={sic.purchase_type as PurchaseType | "mixta"}
            finalAmount={finalAmount}
            currency={sic.currency}
            isService={sic.is_service}
            currentAccountProviders={activeProviders.filter((p) => p.has_current_account)}
            allProviders={activeProviders}
            canAddProviders={canAddProviders}
            currentUserId={profile.id}
            orders={orders}
            gerenciaThreshold={gerenciaThreshold}
          />
        </div>

        <div className={cn("space-y-4", !stacked && "lg:col-start-1 lg:row-span-2 lg:row-start-1")}>
          <section className={cardClass({ padding: "none", className: "text-sm" })}>
            <div className="flex min-h-12 items-baseline justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <h2 className="text-[15px] font-semibold text-slate-900">Artículos</h2>
              <span className="text-xs text-slate-500">
                {(items ?? []).length} {(items ?? []).length === 1 ? "artículo" : "artículos"}
                {rejectedCount > 0 && ` · ${rejectedCount} ${rejectedCount === 1 ? "rechazado" : "rechazados"}`}
              </span>
            </div>
            <AwardBulkBar />
            {/* Tabla de artículos: columnas fijas y líneas entre columnas; las opcionales solo aparecen si algún artículo las usa. */}
            <PagedItemsTable
              pageSize={15}
              tableClassName={cn(tableClass, "min-w-[34rem]")}
              head={
                <thead className={theadClass}>
                  <tr>
                    <AwardSelectAllTh />
                    <th scope="col" className={cn(thClass, "w-12 text-right")}>N°</th>
                    <th scope="col" className={cn(thClass, colDividerClass)}>Artículo</th>
                    <th scope="col" className={cn(thClass, colDividerClass, "w-24")}>Unidad</th>
                    <th scope="col" className={cn(thClass, colDividerClass, "w-24 text-right")}>Cantidad</th>
                    <AwardOrderTh />
                    {multiOrder && sic.status !== "cotizando" && <th scope="col" className={cn(thClass, colDividerClass, "w-40")}>Proveedor</th>}
                    {showReceivedCol && <th scope="col" className={cn(thClass, colDividerClass, "w-40")}>Recibido</th>}
                    {showRefCol && <th scope="col" className={cn(thClass, colDividerClass, "w-36")}>Referencia</th>}
                    {showCertCol && <th scope="col" className={cn(thClass, colDividerClass, "w-36")}>Cert. de calidad</th>}
                  </tr>
                </thead>
              }
              rows={(items ?? []).map((item, i) => {
                const itemFile = filesWithUrls.find((f) => f.item_id === item.id && f.file_type === "referencia");
                const itemCertFiles = filesWithUrls.filter(
                  (f) => f.item_id === item.id && f.file_type === "certificado_calidad"
                );
                const rejected = item.review_status === "rechazado";
                const { unit, rest: specsText } = splitUnit(item.specs);
                const empty = <span className="text-slate-400">-</span>;
                return (
                  <tr key={item.id} className={rejected ? "border-t border-slate-200 bg-red-50" : trClass}>
                    <AwardSelectTd itemId={item.id} rejected={rejected} />
                    <td className={cn(itemTd, numClass, "text-right text-slate-400")}>{i + 1}</td>
                    <td className={cn(itemTd, colDividerClass)}>
                      <p className={`[overflow-wrap:anywhere] ${rejected ? "text-slate-400 line-through" : "text-slate-800"}`}>
                        {item.description}
                      </p>
                      {specsText && <p className="mt-0.5 whitespace-pre-line text-slate-500 [overflow-wrap:anywhere]">{specsText}</p>}
                      {rejected && (
                        <p className="mt-1.5 text-xs font-medium text-red-700 [overflow-wrap:anywhere]">
                          Rechazado, no se compra{item.review_note ? `: ${item.review_note}` : ""}
                        </p>
                      )}
                      {!rejected && item.review_note && sic.status === "en_observacion" && (
                        <p className="mt-1.5 text-xs font-medium text-attention-strong [overflow-wrap:anywhere]">
                          Observación: {item.review_note}
                        </p>
                      )}
                    </td>
                    <td className={cn(itemTd, colDividerClass, rejected ? "text-slate-400" : "text-slate-600")}>{unit ?? empty}</td>
                    <td
                      className={cn(
                        itemTd,
                        colDividerClass,
                        numClass,
                        "text-right",
                        rejected ? "text-slate-400 line-through" : "text-slate-800"
                      )}
                    >
                      {item.quantity}
                    </td>
                    <AwardOrderTd itemId={item.id} label={item.description} rejected={rejected} />
                    {multiOrder && sic.status !== "cotizando" && (
                      <td className={cn(itemTd, colDividerClass, "text-slate-600 [overflow-wrap:anywhere]")}>
                        {orderOf(item.order_id) ? orderLabel(orderOf(item.order_id)!) : empty}
                      </td>
                    )}
                    {showReceivedCol && (
                      <td className={cn(itemTd, colDividerClass)}>
                        {!rejected && (item.received_quantity > 0 || item.cancelled_quantity > 0) ? (
                          <Avance hecho={item.received_quantity} total={item.quantity} faltante={item.cancelled_quantity} />
                        ) : (
                          empty
                        )}
                      </td>
                    )}
                    {showRefCol && (
                      <td className={cn(itemTd, colDividerClass, "text-xs [overflow-wrap:anywhere]")}>
                        {item.reference_link || itemFile ? (
                          <span className="flex flex-col items-start gap-1">
                            {item.reference_link && (
                              <a href={item.reference_link} target="_blank" className="text-primary hover:underline">
                                Link
                              </a>
                            )}
                            {itemFile && <FilePreview url={itemFile.url} fileName={itemFile.file_name} />}
                          </span>
                        ) : (
                          empty
                        )}
                      </td>
                    )}
                    {showCertCol && (
                      <td className={cn(itemTd, colDividerClass, "text-xs")}>
                        {!item.requires_quality_cert ? (
                          empty
                        ) : itemCertFiles.length === 0 ? (
                          <span className="font-medium text-attention-strong">Pendiente</span>
                        ) : (
                          <span className="flex flex-col items-start gap-1">
                            {itemCertFiles.map((f) => (
                              <FilePreview key={f.id} url={f.url} fileName={f.file_name} label="Ver" />
                            ))}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            />
          </section>

          {showOrdersPanel && (
            <section className={cardClass({ padding: "none", className: "text-sm" })}>
              <div className="flex min-h-12 items-baseline justify-between gap-3 border-b border-slate-200 px-4 py-3">
                <h2 className="text-[15px] font-semibold text-slate-900">Órdenes de compra</h2>
                <span className={`${numClass} text-xs text-slate-500`}>
                  {liveOrders.length} {liveOrders.length === 1 ? "orden" : "órdenes"}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className={cn(tableClass, "min-w-[34rem]")}>
                  <thead className={theadClass}>
                    <tr>
                      <th scope="col" className={thClass}>Proveedor</th>
                      <th scope="col" className={cn(thClass, colDividerClass, "w-36")}>Modalidad</th>
                      <th scope="col" className={cn(thClass, colDividerClass, "w-28")}>N° OC</th>
                      <th scope="col" className={cn(thClass, colDividerClass, "w-28")}>Estado</th>
                      <th scope="col" className={cn(thClass, colDividerClass, "w-24 text-right")}>Artículos</th>
                      {showAmount && <th scope="col" className={cn(thClass, colDividerClass, "w-36 text-right")}>Monto</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => {
                      const count = activeItems.filter((it) => it.order_id === o.id).length;
                      const anulada = o.status === "anulada";
                      return (
                        <tr key={o.id} className={trClass}>
                          <td className={cn(tdClass, "[overflow-wrap:anywhere]", anulada ? "text-slate-400 line-through" : "text-slate-800")}>
                            {orderLabel(o)}
                            {o.isService && (
                              <Badge tone="neutral" size="sm" className="ml-2">
                                Servicio
                              </Badge>
                            )}
                          </td>
                          <td className={cn(tdClass, colDividerClass, "text-slate-600")}>{PURCHASE_TYPE_LABEL[o.purchaseType]}</td>
                          <td className={cn(tdClass, colDividerClass, numClass, o.poNumber ? "text-slate-800" : "text-slate-400")}>
                            {o.poNumber ?? "—"}
                          </td>
                          <td className={cn(tdClass, colDividerClass)}>
                            <Badge tone={ORDER_STATUS[o.status].tone} size="sm">
                              {ORDER_STATUS[o.status].label}
                            </Badge>
                          </td>
                          <td className={cn(tdClass, colDividerClass, numClass, "text-right text-slate-600")}>{count}</td>
                          {showAmount && (
                            <td className={cn(tdClass, colDividerClass, numClass, "text-right text-slate-800")}>
                              {formatAmount(o.amount, sic.currency)}
                              {o.approvedAmount !== null && o.approvedAmount !== o.amount && (
                                <span className="block text-xs text-slate-500">Aprobado {formatAmount(o.approvedAmount, sic.currency)}</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className={cardClass({ padding: "none", className: "text-sm" })}>
            <h2 className="flex min-h-12 items-center border-b border-slate-200 px-4 text-[15px] font-semibold text-slate-900">Archivos</h2>
            {sicFiles.length === 0 ? (
              <div className="px-4">
                <EmptyState size="sm" title="Sin archivos" />
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {sicFiles.map((f) => (
                  <li key={f.id} className="flex min-h-11 items-center gap-3 px-4 py-2">
                    {f.file_type === "factura" ? (
                      <IconReceipt className="h-4 w-4 shrink-0 text-slate-400" />
                    ) : (
                      <IconFileText className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-slate-800" title={f.file_name}>
                      {f.file_name}
                    </span>
                    <span className="hidden shrink-0 text-xs text-slate-500 sm:inline">
                      {FILE_TYPE_LABELS[f.file_type as SicFileType]}
                      {multiOrder && orderOf(f.order_id) ? ` · ${orderLabel(orderOf(f.order_id)!)}` : ""}
                    </span>
                    <span className="shrink-0 text-xs">
                      <FilePreview url={f.url} fileName={f.file_name} label="Ver" />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className={cn("space-y-4", !stacked && "lg:col-start-2 lg:row-start-2")}>
          <SicChat
            key={sic.id}
            sicId={sic.id}
            currentUserId={profile.id}
            initialMessages={messages ?? []}
            lastReadAt={messagesRead?.last_read_at ?? null}
            readOnly={CHAT_CLOSED_STATUSES.includes(sic.status)}
          />
          <SicHistorial eventos={historial} />
        </div>
      </div>
      </AwardProvider>
    </div>
  );
}
