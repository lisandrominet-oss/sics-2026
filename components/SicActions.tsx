"use client";

import { inputClass, inputCompactClass, eyebrowClass, numClass } from "@/lib/ui";
import { cn } from "@/lib/cn";
import { PURCHASE_TYPE_LABEL, orderLabel, type PurchaseType, type SicOrder } from "@/lib/sicOrders";
import { AwardPanel, useAward, type AwardPayload } from "@/components/SicAward";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InfoTip from "@/components/ui/InfoTip";
import Modal from "@/components/ui/Modal";
import ProviderPicker from "@/components/ui/ProviderPicker";
import Menu, { type MenuItem } from "@/components/ui/Menu";
import Avance from "@/components/ui/Avance";
import StatusBadge from "@/components/StatusBadge";
import Badge from "@/components/ui/Badge";
import {
  IconBan,
  IconCheck,
  IconClip,
  IconEye,
  IconFileText,
  IconPackage,
  IconPencil,
  IconReceipt,
  IconTruck,
  IconUpload,
  IconX,
} from "@/components/icons";
import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { notify } from "@/lib/notify";
import { useConfirm } from "@/components/ui/ConfirmProvider";
import ObraItemPicker from "@/components/obras/ObraItemPicker";
import ItemsEditor, { EMPTY_ITEM, type ItemDraft } from "@/components/ItemsEditor";
import { DropOverlay } from "@/components/ui/FileDropzone";
import { useFileDrop } from "@/lib/useFileDrop";
import {
  REQUESTER_CANCELLABLE_STATUSES,
  REQUESTER_EDITABLE_STATUSES,
  TERMINAL_STATUSES,
  PROJECT_TALLER,
  sanitizeFileName,
  formatAmount,
  type SicFileType,
  type SicStatus,
  type UserRole,
} from "@/lib/constants";

type SicFile = {
  id: string;
  file_type: SicFileType;
  storage_path: string;
  file_name: string;
  // OC a la que pertenece (orden de compra, remito o factura de un proveedor).
  order_id?: string | null;
};

type EditItem = {
  id: string;
  description: string;
  quantity: number;
  receivedQuantity: number;
  // Unidades que el proveedor no entrega (faltante registrado por Compras): ya no se esperan.
  cancelledQuantity: number;
  specs: string | null;
  referenceLink: string | null;
  existingFileName: string | null;
  existingFileId: string | null;
  existingFilePath: string | null;
  reviewNote: string | null;
  requiresQualityCert: boolean;
  certFiles: SicFile[];
  // OC (proveedor) a la que se adjudicó el artículo.
  orderId: string | null;
};

type EditData = {
  subject: string;
  projectId: string | null;
  projectNodeId: string | null;
  neededByDate: string | null;
  items: EditItem[];
};

// Resta de cantidades con decimales sin arrastrar error de coma flotante (0.3 - 0.1 = 0.19999999999999998).
function remainingQty(it: { quantity: number; receivedQuantity: number; cancelledQuantity: number }) {
  return Math.max(Math.round((it.quantity - it.receivedQuantity - it.cancelledQuantity) * 100) / 100, 0);
}

function plural(n: number, uno: string, varios: string) {
  return `${n} ${n === 1 ? uno : varios}`;
}

export default function SicActions({
  sicId,
  status,
  role,
  isRequester,
  isAreaBoss,
  needsMyApproval,
  editing,
  catalog,
  existingFiles,
  editData,
  projects,
  purchaseType,
  finalAmount: savedAmount,
  currency,
  isService,
  currentAccountProviders,
  allProviders: initialProviders,
  canAddProviders = false,
  currentUserId,
  orders,
  gerenciaThreshold,
}: {
  sicId: string;
  status: SicStatus;
  role: UserRole;
  isRequester: boolean;
  isAreaBoss: boolean;
  // "Te toca": la decisión de esta etapa es del usuario (se calcula en la página).
  needsMyApproval: boolean;
  // Formulario de edición abierto (?editar=1): solo antes de que Compras la acepte.
  editing: boolean;
  catalog: string[];
  existingFiles: SicFile[];
  editData: EditData;
  projects: { id: string; name: string }[];
  // Resumen de la SIC: la modalidad de sus OC, o "mixta" si tiene varias.
  purchaseType: PurchaseType | "mixta";
  finalAmount: number | null;
  currency: "ARS" | "USD";
  isService: boolean;
  currentAccountProviders: { id: string; name: string }[];
  allProviders: { id: string; name: string }[];
  // Alta de proveedores desde "Emitir OC" (quien tiene el módulo Proveedores).
  canAddProviders?: boolean;
  currentUserId: string;
  orders: SicOrder[];
  // Tope en ARS a partir del cual la SIC pasa a Gerencia (null si el usuario no lo puede leer).
  gerenciaThreshold: number | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, setLoading] = useState(false);
  // Proveedores dados de alta al emitir una OC: se suman a la lista sin refrescar la página.
  const [addedProviders, setAddedProviders] = useState<{ id: string; name: string }[]>([]);
  const allProviders = [...initialProviders, ...addedProviders.filter((p) => !initialProviders.some((x) => x.id === p.id))].sort(
    (x, y) => x.name.localeCompare(y.name)
  );
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState(false);
  const [closeTried, setCloseTried] = useState(false);
  const [dialog, setDialog] = useState<null | "faltante" | "anular" | "corregir">(null);
  const confirm = useConfirm();
  const confirming = useRef(false);
  const comparisonInput = useRef<HTMLInputElement>(null);
  // Monto de cada OC de cuenta corriente (se carga con la orden emitida o recibida).
  const [ccAmounts, setCcAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(orders.map((o) => [o.id, o.amount !== null ? String(o.amount) : ""]))
  );
  const award = useAward();
  // OC de cuenta corriente ya emitidas: su monto se carga después (con la factura del proveedor a la vista).
  const multiOrder = orders.filter((o) => o.status !== "anulada").length > 1;
  const ccOrders = orders.filter((o) => o.purchaseType === "cuenta_corriente" && (o.status === "emitida" || o.status === "recibida"));

  const findFile = (type: SicFileType) => existingFiles.find((f) => f.file_type === type);
  const hasFactura = !!findFile("factura");
  const isCurrentAccount = purchaseType === "cuenta_corriente";
  const isCompras = ["compras", "admin"].includes(role);

  async function uploadFile(file: File, fileType: SicFileType, itemId?: string, orderId?: string) {
    const supabase = createClient();
    const path = `${sicId}/${fileType}/${Date.now()}-${sanitizeFileName(file.name)}`;
    const { error: upErr } = await supabase.storage
      .from("sic-files")
      .upload(path, file, { contentType: file.type || "application/octet-stream" });
    if (upErr) throw upErr;
    const { data, error: rpcErr } = await supabase.rpc("attach_file", {
      p_sic_id: sicId,
      p_file_type: fileType,
      p_storage_path: path,
      p_file_name: file.name,
      ...(itemId ? { p_item_id: itemId } : {}),
      ...(orderId ? { p_order_id: orderId } : {}),
    });
    if (rpcErr) throw rpcErr;
    return (data as SicFile | null) ?? null;
  }

  // Varios archivos (arrastrados juntos o elegidos juntos): se suben en fila dentro de una sola acción.
  async function uploadFiles(files: File[], fileType: SicFileType, itemId?: string, orderId?: string) {
    let done = 0;
    for (const f of files) {
      try {
        await uploadFile(f, fileType, itemId, orderId);
        done += 1;
      } catch (e) {
        if (done > 0) router.refresh();
        const msg = e instanceof Error ? e.message : (e as { message?: string })?.message ?? "Ocurrió un error";
        return { error: { message: files.length > 1 ? `${msg} (se subieron ${done} de ${files.length})` : msg } };
      }
    }
    return { error: null };
  }

  // Cotizaciones de una OC: se suben como archivo de la SIC y award_sic las vincula a su OC al adjudicar.
  // Se recuerdan las recién subidas: el refresh de la página puede tardar en traerlas en existingFiles.
  const uploadedQuotes = useRef<Record<string, SicFile>>({});
  const quoteById = (id: string) => existingFiles.find((f) => f.id === id) ?? uploadedQuotes.current[id];
  async function uploadQuotes(files: File[]): Promise<string[]> {
    const ids: string[] = [];
    setLoading(true);
    try {
      for (const f of files) {
        const row = await uploadFile(f, "cotizacion");
        if (row) {
          uploadedQuotes.current[row.id] = row;
          ids.push(row.id);
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : (e as { message?: string })?.message ?? "Ocurrió un error";
      notify.error("No se pudo subir la cotización", msg);
    } finally {
      setLoading(false);
      router.refresh();
    }
    return ids;
  }

  const quoteField = (fileIds: string[], onChange: (fn: (prev: string[]) => string[]) => void) => (
    <MultiFileRow
      disabled={loading}
      label="Cotización"
      files={fileIds.map(quoteById).filter((f): f is SicFile => !!f)}
      onUpload={async (fs) => {
        const ids = await uploadQuotes(fs);
        if (ids.length > 0) onChange((prev) => [...prev, ...ids]);
      }}
      onDelete={(f) =>
        run(
          async () => {
            const res = await deleteFile(f);
            // Sale del borrador solo si se borró de verdad.
            if (!res.error) onChange((prev) => prev.filter((id) => id !== f.id));
            return res;
          },
          { keepNote: true }
        )
      }
    />
  );

  // Cotizaciones que quedaron sin OC (se quitó la OC o se canceló la adjudicación). El comentario no se toca.
  const discardQuotes = (ids: string[]) => {
    const toDelete = ids.map(quoteById).filter((f): f is SicFile => !!f);
    if (toDelete.length === 0) return;
    run(
      async () => {
        for (const f of toDelete) {
          const res = await deleteFile(f);
          if (res.error) return res;
        }
        return { error: null };
      },
      { keepNote: true }
    );
  };

  async function deleteFile(file: SicFile) {
    const supabase = createClient();
    await supabase.storage.from("sic-files").remove([file.storage_path]);
    return supabase.rpc("delete_sic_file", { p_file_id: file.id });
  }

  // keepNote: acciones de archivos durante la adjudicación, que no deben borrar el comentario ya escrito.
  async function run(action: () => Promise<{ error: { message: string } | null }>, opts?: { keepNote?: boolean }) {
    setLoading(true);
    try {
      const { error } = await action();
      if (error) {
        notify.error("No se pudo completar la acción", error.message);
        return;
      }
      if (!opts?.keepNote) setNote("");
      notify.success("Cambios guardados");
      router.refresh();
    } catch (e) {
      notify.error("No se pudo completar la acción", e instanceof Error ? e.message : "Ocurrió un error");
    } finally {
      setLoading(false);
    }
  }

  const supabase = createClient();
  // Comentario de los paneles. Compras ve un ojo: lo que escribe lo lee el taller en el historial.
  const NoteBox = (
    <CommentField
      value={note}
      onChange={(v) => {
        setNote(v);
        setNoteError(false);
      }}
      showAudience={isCompras}
      error={noteError ? "Escribí el motivo" : undefined}
      className="mt-2"
    />
  );
  // Acciones que exigen comentario (pedir corrección, rechazar): el error aparece recién al intentar.
  function withNote(action: () => void) {
    if (!note.trim()) {
      setNoteError(true);
      return;
    }
    setNoteError(false);
    action();
  }

  // Compras/admin anulan en cualquier estado no terminal; quien emitió la SIC, solo antes de que Compras la acepte.
  const canCancel =
    (isCompras && !TERMINAL_STATUSES.includes(status)) ||
    (isRequester && REQUESTER_CANCELLABLE_STATUSES.includes(status));
  // Antes de que Compras la acepte, quien emitió la SIC (o admin) puede corregirla. En observación ya tiene su propio panel.
  const canEditBeforeCompras =
    status !== "en_observacion" && REQUESTER_EDITABLE_STATUSES.includes(status) && (role === "admin" || isRequester);
  const canApproveAsBoss = role === "admin" || isAreaBoss;
  const canValidateTechnically = role === "admin" || isRequester || isAreaBoss;
  const itemsRequiringCert = editData.items.filter((it) => it.requiresQualityCert);
  const canManageCerts = ["compras", "admin"].includes(role) && itemsRequiringCert.length > 0;
  const canRegisterShortfall = isCompras && !isService && (status === "aprobada" || status === "orden_emitida");
  // Compras corrige cantidad, descripción y especificaciones antes de adjudicar (si ya adjudicó, primero la rehace).
  const canCorrectItems =
    isCompras && (status === "enviada" || status === "cotizando") && !orders.some((o) => o.status !== "anulada");

  // Adjudicación unificada (award_sic): las OC con su modalidad, proveedor, monto y artículos de la tabla.
  const submitAward = (payload: AwardPayload) =>
    run(() => supabase.rpc("award_sic", { p_sic_id: sicId, p_orders: payload, p_note: note || undefined }));

  function renderStatusPanel(): React.ReactNode {
  if (status === "enviada" && ["compras", "admin"].includes(role) && award?.active) {
    return (
      <ActionCard title="Adjudicación" icon={<IconReceipt className="h-4 w-4" />}>
        <AwardPanel
          currency={currency}
          gerenciaThreshold={gerenciaThreshold}
          noteField={NoteBox}
          hasNote={note.trim() !== ""}
          quoteField={quoteField}
          onDiscardQuotes={discardQuotes}
          loading={loading}
          onCancel={() => award.setActive(false)}
          onSubmit={submitAward}
        />
      </ActionCard>
    );
  }

  if (status === "enviada" && ["compras", "admin"].includes(role)) {
    return (
      <ActionCard title="Revisión" icon={<IconCheck className="h-4 w-4" />}>
        {NoteBox}
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn
            onClick={() => run(() => supabase.rpc("compras_review_sic", { p_sic_id: sicId, p_decision: "aceptar", p_note: note || null }))}
            loading={loading}
          >
            Aceptar
          </Btn>
          <Btn
            variant="warning"
            onClick={() => withNote(() => run(() => supabase.rpc("compras_review_sic", { p_sic_id: sicId, p_decision: "observar", p_note: note })))}
            loading={loading}
          >
            Pedir corrección
          </Btn>
          <Btn
            variant="danger"
            onClick={() => run(() => supabase.rpc("compras_review_sic", { p_sic_id: sicId, p_decision: "rechazar", p_note: note || null }))}
            loading={loading}
          >
            Rechazar
          </Btn>
        </div>
        {editData.items.length > 1 && (
          <ItemReviewPanel items={editData.items} sicId={sicId} stage="compras" onDone={() => { notify.success("Revisión por ítem registrada"); router.refresh(); }} />
        )}
        {award && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <Button variant="link" size="sm" onClick={() => award.setActive(true)}>
              Adjudicar ahora
            </Button>
          </div>
        )}
      </ActionCard>
    );
  }

  if (status === "pendiente_aprobacion_jefe" && canApproveAsBoss) {
    return (
      <ActionCard title="Aprobación" icon={<IconCheck className="h-4 w-4" />}>
        {NoteBox}
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn
            onClick={() => run(() => supabase.rpc("jefe_review_sic", { p_sic_id: sicId, p_decision: "aceptar", p_note: note || null }))}
            loading={loading}
          >
            Aprobar
          </Btn>
          <Btn
            variant="warning"
            onClick={() => withNote(() => run(() => supabase.rpc("jefe_review_sic", { p_sic_id: sicId, p_decision: "observar", p_note: note })))}
            loading={loading}
          >
            Pedir corrección
          </Btn>
          <Btn
            variant="danger"
            onClick={() =>
              withNote(async () => {
                // Rechazar es definitivo: se confirma en vez de avisarlo con un texto fijo.
                if (confirming.current) return;
                confirming.current = true;
                const ok = await confirm({
                  title: "¿Rechazar la SIC?",
                  description: "No se puede deshacer.",
                  confirmLabel: "Rechazar",
                  destructive: true,
                });
                confirming.current = false;
                if (ok) run(() => supabase.rpc("jefe_review_sic", { p_sic_id: sicId, p_decision: "rechazar", p_note: note }));
              })
            }
            loading={loading}
          >
            Rechazar
          </Btn>
        </div>
        {editData.items.length > 1 && (
          <ItemReviewPanel items={editData.items} sicId={sicId} stage="jefe" onDone={() => { notify.success("Revisión por ítem registrada"); router.refresh(); }} />
        )}
      </ActionCard>
    );
  }

  if (status === "en_observacion" && (role === "admin" || isRequester)) {
    return <ObservacionEditor mode="observacion" sicId={sicId} editData={editData} projects={projects} catalog={catalog} onDone={() => { notify.success("SIC corregida y reenviada"); router.refresh(); }} />;
  }

  if (status === "cotizando" && ["compras", "admin"].includes(role)) {
    return (
      <ActionCard title="Adjudicación" icon={<IconReceipt className="h-4 w-4" />}>
        <AwardPanel
          currency={currency}
          gerenciaThreshold={gerenciaThreshold}
          noteField={NoteBox}
          hasNote={note.trim() !== ""}
          quoteField={quoteField}
          onDiscardQuotes={discardQuotes}
          loading={loading}
          onSubmit={submitAward}
        />
      </ActionCard>
    );
  }

  if (status === "pendiente_validacion_tecnica" && canValidateTechnically) {
    return (
      <ActionCard title="Validación técnica" icon={<IconCheck className="h-4 w-4" />}>
        {NoteBox}
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn onClick={() => run(() => supabase.rpc("technical_review", { p_sic_id: sicId, p_aprobar: true, p_note: note || null }))} loading={loading}>
            Aprobar
          </Btn>
          <Btn variant="danger" onClick={() => run(() => supabase.rpc("technical_review", { p_sic_id: sicId, p_aprobar: false, p_note: note || null }))} loading={loading}>
            Pedir corrección
          </Btn>
        </div>
      </ActionCard>
    );
  }

  if (status === "pendiente_aprobacion_gerencia" && ["gerencia", "admin"].includes(role)) {
    return (
      <ActionCard title="Aprobación" icon={<IconCheck className="h-4 w-4" />}>
        {NoteBox}
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn onClick={() => run(() => supabase.rpc("gerencia_decision", { p_sic_id: sicId, p_aprobar: true, p_note: note || null }))} loading={loading}>
            Aprobar
          </Btn>
          <Btn variant="danger" onClick={() => run(() => supabase.rpc("gerencia_decision", { p_sic_id: sicId, p_aprobar: false, p_note: note || null }))} loading={loading}>
            Rechazar
          </Btn>
        </div>
      </ActionCard>
    );
  }

  // OC por proveedor. Las que faltan emitir se muestran en "aprobada" y también con la SIC ya emitida (se emiten de a una).
  const pendingOrders = orders.filter((o) => o.status === "pendiente");
  const IssueBlock =
    isCompras && (status === "aprobada" || status === "orden_emitida") && pendingOrders.length > 0 ? (
      <ActionCard
        title={pendingOrders.length > 1 ? "Órdenes de compra" : "Orden de compra"}
        icon={<IconReceipt className="h-4 w-4" />}
      >
        {/* Varias OC: separadas por divisores, sin una caja por orden. */}
        <div className="divide-y divide-slate-200 [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
          {pendingOrders.map((o) => (
            <IssueOrderRow
              key={o.id}
              order={o}
              multi={multiOrder}
              providerRequired={o.purchaseType !== "directa"}
              currency={currency}
              itemCount={editData.items.filter((it) => it.orderId === o.id).length}
              providers={allProviders}
              canAddProviders={canAddProviders}
              currentUserId={currentUserId}
              onProviderCreated={(p) => setAddedProviders((prev) => [...prev, p])}
              takenProviderIds={orders.filter((x) => x.id !== o.id && x.providerId).map((x) => x.providerId!)}
              file={existingFiles.find((f) => f.file_type === "orden_compra" && f.order_id === o.id)}
              disabled={loading}
              loading={loading}
              onUpload={(f) => run(() => uploadFile(f, "orden_compra", undefined, o.id).then(() => ({ error: null })))}
              onDelete={(f) => run(() => deleteFile(f))}
              onIssue={({ poNumber, isService: service, providerId }) =>
                run(() =>
                  supabase.rpc("issue_order", {
                    p_order_id: o.id,
                    p_po_number: poNumber || undefined,
                    p_is_service: service,
                    ...(providerId ? { p_provider_id: providerId } : {}),
                    p_note: note || undefined,
                  })
                )
              }
            />
          ))}
        </div>
        {NoteBox}
        {/* Con un faltante registrado no se rehace (misma regla que revert_sic_to_normal). */}
        {status === "aprobada" &&
          !orders.some((o) => o.status === "anulada") &&
          !editData.items.some((it) => it.cancelledQuantity > 0) && (
          <div className="mt-3">
            <Button
              variant="link"
              size="sm"
              disabled={loading}
              onClick={async () => {
                if (confirming.current) return;
                confirming.current = true;
                const ok = await confirm({
                  title: "¿Rehacer la adjudicación?",
                  description: "La SIC vuelve a cotización y se borran las órdenes sin emitir.",
                  confirmLabel: "Rehacer",
                });
                confirming.current = false;
                if (ok) run(() => supabase.rpc("revert_sic_to_normal", { p_sic_id: sicId, p_note: note || undefined }));
              }}
            >
              Rehacer adjudicación
            </Button>
          </div>
        )}
      </ActionCard>
    ) : null;

  if (status === "aprobada" && isCompras) {
    return IssueBlock;
  }

  // Pañol recibe la mercadería; Compras puede recibir cualquier compra y es quien recibe los servicios.
  // Cada OC emitida se recibe por separado (su remito y sus artículos).
  if (status === "orden_emitida" && (role === "compras" || role === "admin" || role === "panol")) {
    const toReceive = orders.filter((o) => o.status === "emitida" && (isCompras || !o.isService));
    const legacy = orders.length === 0;
    if (legacy && role === "panol" && isService) return null;
    const receptions = legacy ? (
      <RecepcionEditor
        key={editData.items.map((it) => remainingQty(it)).join(",")}
        sicId={sicId}
        items={editData.items}
        isService={isService}
        showAudience={isCompras}
        remitoFiles={existingFiles.filter((f) => f.file_type === "remito")}
        onUploadRemito={(fs) => run(() => uploadFiles(fs, "remito"))}
        filesDisabled={loading}
        facturaFiles={isCompras ? existingFiles.filter((f) => f.file_type === "factura") : undefined}
        onUploadFactura={(fs) => run(() => uploadFiles(fs, "factura"))}
        onDeleteFile={(f) => run(() => deleteFile(f))}
        onDone={() => { notify.success("Recepción registrada"); router.refresh(); }}
      />
    ) : (
      toReceive.map((o) => {
        const orderItems = editData.items.filter((it) => it.orderId === o.id);
        const ofOrder = (f: SicFile) => f.order_id === o.id || (!f.order_id && !multiOrder);
        return (
          <RecepcionEditor
            key={`${o.id}-${orderItems.map((it) => remainingQty(it)).join(",")}`}
            sicId={sicId}
            orderId={o.id}
            title={multiOrder ? orderLabel(o) : undefined}
            items={orderItems}
            isService={o.isService}
            showAudience={isCompras}
            remitoFiles={existingFiles.filter((f) => f.file_type === "remito" && ofOrder(f))}
            onUploadRemito={(fs) => run(() => uploadFiles(fs, "remito", undefined, o.id))}
            filesDisabled={loading}
            facturaFiles={isCompras ? existingFiles.filter((f) => f.file_type === "factura" && ofOrder(f)) : undefined}
            onUploadFactura={(fs) => run(() => uploadFiles(fs, "factura", undefined, o.id))}
            onDeleteFile={(f) => run(() => deleteFile(f))}
            onDone={() => { notify.success("Recepción registrada"); router.refresh(); }}
          />
        );
      })
    );
    if (!IssueBlock && Array.isArray(receptions) && receptions.length === 0) return null;
    return (
      <div className="space-y-6 [&>*+*]:border-t [&>*+*]:border-slate-100 [&>*+*]:pt-6">
        {IssueBlock}
        {receptions}
      </div>
    );
  }

  if (status === "recibida" && ["compras", "admin"].includes(role)) {
    // Por cada OC de la que llegó algo: cuenta corriente pide el monto (tarjeta "Monto sin IVA") y el resto la factura.
    const billable = orders.filter(
      (o) => o.status !== "anulada" && editData.items.some((it) => it.orderId === o.id && it.receivedQuantity > 0)
    );
    const facturasOf = (o: SicOrder) =>
      existingFiles.filter((f) => f.file_type === "factura" && (f.order_id === o.id || (!f.order_id && !multiOrder)));
    const needsFactura = (o: SicOrder) => o.purchaseType !== "cuenta_corriente";
    const missingAmount = billable.find((o) => !needsFactura(o) && o.amount === null);
    const missingFactura = billable.find((o) => needsFactura(o) && facturasOf(o).length === 0);
    const closeBlocker =
      orders.length === 0
        ? isCurrentAccount
          ? savedAmount === null
            ? "Falta cargar el monto"
            : null
          : !hasFactura
            ? "Falta la factura"
            : null
        : missingAmount
          ? multiOrder
            ? `Falta el monto de ${orderLabel(missingAmount)}`
            : "Falta cargar el monto"
          : missingFactura
            ? multiOrder
              ? `Falta la factura de ${orderLabel(missingFactura)}`
              : "Falta la factura"
            : null;
    return (
      <ActionCard title="Cierre" icon={<IconReceipt className="h-4 w-4" />}>
        {orders.length === 0 ? (
          <MultiFileRow
            disabled={loading}
            label="Factura"
            required={!isCurrentAccount}
            files={existingFiles.filter((f) => f.file_type === "factura")}
            onUpload={(fs) => run(() => uploadFiles(fs, "factura"))}
            onDelete={(f) => run(() => deleteFile(f))}
            error={closeTried && !isCurrentAccount && !hasFactura ? "Falta la factura" : undefined}
          />
        ) : (
          <div className="space-y-1.5">
            {billable.map((o) => (
              <MultiFileRow
                key={o.id}
                disabled={loading}
                label={multiOrder ? `Factura · ${orderLabel(o)}` : "Factura"}
                required={needsFactura(o)}
                files={facturasOf(o)}
                onUpload={(fs) => run(() => uploadFiles(fs, "factura", undefined, o.id))}
                onDelete={(f) => run(() => deleteFile(f))}
                error={closeTried && needsFactura(o) && facturasOf(o).length === 0 ? "Falta la factura" : undefined}
              />
            ))}
          </div>
        )}
        {NoteBox}
        <div className="mt-3">
          <Btn
            onClick={() => {
              setCloseTried(true);
              if (closeBlocker) return;
              run(() => supabase.rpc("close_sic", { p_sic_id: sicId, p_note: note || undefined }));
            }}
            loading={loading}
          >
            Cerrar SIC
          </Btn>
        </div>
        {closeTried && closeBlocker && !closeBlocker.startsWith("Falta la factura") && (
          <p className="mt-2 text-xs text-red-600">{closeBlocker}</p>
        )}
      </ActionCard>
    );
  }

  return null;
  }

  if (canEditBeforeCompras && editing) {
    return (
      <ObservacionEditor
        mode="edicion"
        sicId={sicId}
        editData={editData}
        projects={projects}
        catalog={catalog}
        onCancel={() => router.replace(pathname)}
        onDone={() => {
          notify.success("SIC actualizada");
          router.replace(pathname);
          router.refresh();
        }}
      />
    );
  }

  // La comparación de precios (archivo de la SIC) se adjunta desde el menú mientras se adjudica.
  const canAttachComparison = isCompras && (status === "cotizando" || (status === "enviada" && !!award?.active));
  const comparison = findFile("comparacion");

  // Acciones secundarias en el menú "⋯": no compiten con la acción de la etapa.
  const menuItems: MenuItem[] = [
    ...(canAttachComparison
      ? [
          {
            label: comparison ? "Reemplazar comparación" : "Adjuntar comparación",
            icon: <IconClip className="h-4 w-4" />,
            onSelect: () => comparisonInput.current?.click(),
          },
        ]
      : []),
    ...(canCorrectItems
      ? [{ label: "Corregir artículos", icon: <IconPencil />, onSelect: () => setDialog("corregir") }]
      : []),
    ...(canRegisterShortfall
      ? [{ label: "Registrar faltante", icon: <IconPackage className="h-4 w-4" />, onSelect: () => setDialog("faltante") }]
      : []),
    ...(canEditBeforeCompras
      ? [{ label: "Editar solicitud", icon: <IconPencil />, onSelect: () => router.push(`${pathname}?editar=1`) }]
      : []),
    ...(canCancel
      ? [
          ...(canRegisterShortfall || canEditBeforeCompras || canAttachComparison || canCorrectItems
            ? [{ type: "separator" as const }]
            : []),
          { label: "Anular SIC", icon: <IconBan />, danger: true, onSelect: () => setDialog("anular") },
        ]
      : []),
  ];

  const panel = renderStatusPanel();
  // El formulario de corrección trae su propio recuadro: va debajo de la tarjeta de estado, no adentro.
  const panelIsEditor = status === "en_observacion" && (role === "admin" || isRequester);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <StatusBadge status={status} />
            {needsMyApproval && (
              <span className="inline-flex items-center rounded-lg bg-attention-soft px-2.5 py-0.5 text-xs font-semibold text-attention-strong">Te toca</span>
            )}
          </div>
          {menuItems.length > 0 && <Menu items={menuItems} />}
          {canAttachComparison && (
            <input
              ref={comparisonInput}
              type="file"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                run(async () => {
                  if (comparison) {
                    const { error } = await deleteFile(comparison);
                    if (error) return { error };
                  }
                  await uploadFile(f, "comparacion");
                  return { error: null };
                });
              }}
            />
          )}
        </div>
        {panel && !panelIsEditor && <div className="mt-4 border-t border-slate-100 pt-4">{panel}</div>}
      </Card>
      {panelIsEditor && panel}
      {isCompras && ["orden_emitida", "recibida"].includes(status) && ccOrders.length > 0 && (
        <Card>
          <ActionCard title="Monto sin IVA" icon={<IconReceipt className="h-4 w-4" />}>
            <div className="space-y-3">
              {ccOrders.map((o) => (
                <div key={o.id}>
                  {ccOrders.length > 1 || multiOrder ? <p className={eyebrowClass}>{orderLabel(o)}</p> : null}
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={ccAmounts[o.id] ?? ""}
                      onChange={(e) => setCcAmounts({ ...ccAmounts, [o.id]: e.target.value })}
                      placeholder={`Monto ${currency}`}
                      aria-label={`Monto sin IVA de ${orderLabel(o)}, en ${currency}`}
                      className={cn(inputCompactClass, numClass, "min-h-11 w-40 sm:min-h-8")}
                    />
                    <Btn
                      onClick={() =>
                        run(() => supabase.rpc("set_order_amount", { p_order_id: o.id, p_amount: Number(ccAmounts[o.id]) }))
                      }
                      loading={loading}
                      disabled={!ccAmounts[o.id]}
                    >
                      {o.amount === null ? "Guardar" : "Actualizar"}
                    </Btn>
                  </div>
                </div>
              ))}
            </div>
          </ActionCard>
        </Card>
      )}
      {canManageCerts && (
        <Card>
          <ActionCard title="Certificados de calidad" icon={<IconFileText className="h-4 w-4" />}>
            <div className="space-y-1.5">
              {itemsRequiringCert.map((item) => (
                <MultiFileRow
                  disabled={loading}
                  key={item.id}
                  label={item.description}
                  files={item.certFiles}
                  onUpload={(fs) => run(() => uploadFiles(fs, "certificado_calidad", item.id))}
                  onDelete={(f) => run(() => deleteFile(f))}
                />
              ))}
            </div>
          </ActionCard>
        </Card>
      )}
      {canRegisterShortfall && (
        <ShortfallModal
          open={dialog === "faltante"}
          onClose={() => setDialog(null)}
          sicId={sicId}
          items={editData.items}
          orders={orders}
          savedAmount={savedAmount}
          currency={currency}
          onDone={(withChild) => {
            setDialog(null);
            notify.success("Faltante registrado", withChild ? "Lo que falta quedó en una SIC nueva." : undefined);
            router.refresh();
          }}
        />
      )}
      {canCorrectItems && (
        <CorrectItemsModal
          // Si los artículos cambian (después de guardar o desde otra pestaña), arranca con los valores nuevos.
          key={editData.items.map((it) => `${it.id}:${it.quantity}:${it.description}:${it.specs ?? ""}`).join("|")}
          open={dialog === "corregir"}
          onClose={() => setDialog(null)}
          sicId={sicId}
          items={editData.items}
          onDone={() => {
            setDialog(null);
            notify.success("Artículos corregidos");
            router.refresh();
          }}
        />
      )}
      {canCancel && (
        <CancelSicModal
          open={dialog === "anular"}
          onClose={() => setDialog(null)}
          sicId={sicId}
          onDone={() => {
            setDialog(null);
            notify.success("SIC anulada");
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function CancelSicModal({ open, onClose, sicId, onDone }: { open: boolean; onClose: () => void; sicId: string; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleCancel() {
    if (!reason.trim()) {
      setError(true);
      return;
    }
    setLoading(true);
    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc("cancel_sic", { p_sic_id: sicId, p_note: reason.trim() });
    setLoading(false);
    if (rpcError) {
      notify.error("No se pudo completar la acción", rpcError.message);
      return;
    }
    setReason("");
    onDone();
  }

  function close() {
    if (loading) return;
    setReason("");
    setError(false);
    onClose();
  }

  return (
    <Modal open={open} onClose={close} title="Anular SIC">
      <textarea
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setError(false);
        }}
        placeholder="Motivo *"
        aria-label="Motivo de la anulación"
        rows={3}
        className={cn("mt-4 w-full rounded-lg border px-3 py-2 text-sm", error ? "border-red-400" : "border-slate-300")}
      />
      {error && <p className="mt-1 text-xs text-red-600">Falta el motivo</p>}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={close} disabled={loading}>
          Volver
        </Button>
        <Button variant="danger" onClick={handleCancel} loading={loading}>
          Anular SIC
        </Button>
      </div>
    </Modal>
  );
}

// Compras corrige artículos sin devolver la SIC al emisor (antes de adjudicar).
// Queda en el recorrido con el valor anterior y el nuevo, y avisa al emisor y al jefe por el chat de la SIC.
type ItemFix = { description: string; specs: string; quantity: string };

function CorrectItemsModal({
  open,
  onClose,
  sicId,
  items,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  sicId: string;
  items: EditItem[];
  onDone: () => void;
}) {
  const initial = () =>
    Object.fromEntries(
      items.map((it) => [it.id, { description: it.description, specs: it.specs ?? "", quantity: String(it.quantity) }])
    ) as Record<string, ItemFix>;
  const [draft, setDraft] = useState<Record<string, ItemFix>>(initial);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);

  const norm = (v: string) => v.trim().replace(/\s+/g, " ");
  const isChanged = (it: EditItem) => {
    const d = draft[it.id];
    if (!d) return false;
    return (
      Number(d.quantity) !== it.quantity ||
      norm(d.description) !== norm(it.description) ||
      d.specs.trim() !== (it.specs ?? "").trim()
    );
  };
  const changed = items.filter(isChanged);
  const invalid = items.some((it) => {
    const d = draft[it.id];
    return !d || !(Number(d.quantity) > 0) || norm(d.description) === "";
  });

  function update(id: string, patch: Partial<ItemFix>) {
    setDraft((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  function close() {
    if (loading) return;
    setDraft(initial());
    setReason("");
    setTried(false);
    onClose();
  }

  async function handleSubmit() {
    setTried(true);
    if (changed.length === 0 || invalid || !reason.trim()) return;
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("compras_edit_sic_items", {
      p_sic_id: sicId,
      p_items: changed.map((it) => ({
        id: it.id,
        quantity: Number(draft[it.id].quantity),
        description: norm(draft[it.id].description),
        specs: draft[it.id].specs.trim() || null,
      })),
      p_note: reason.trim(),
    });
    setLoading(false);
    if (error) {
      notify.error("No se pudo completar la acción", error.message);
      return;
    }
    setReason("");
    setTried(false);
    onDone();
  }

  return (
    <Modal open={open} onClose={close} title="Corregir artículos" className="sm:max-w-xl">
      <ol className="mt-4 divide-y divide-slate-100 border-y border-slate-200">
        {items.map((it, i) => {
          const d = draft[it.id] ?? { description: it.description, specs: it.specs ?? "", quantity: String(it.quantity) };
          const qtyBad = !(Number(d.quantity) > 0);
          const descBad = norm(d.description) === "";
          const qtyChanged = !qtyBad && Number(d.quantity) !== it.quantity;
          return (
            <li key={it.id} className={cn("flex gap-3 px-2 py-3", isChanged(it) && "bg-primary-soft")}>
              <span className={`${numClass} w-5 shrink-0 pt-2 text-right text-xs text-slate-500`}>{i + 1}</span>
              <div className="min-w-0 flex-1 space-y-2">
                <input
                  value={d.description}
                  onChange={(e) => update(it.id, { description: e.target.value })}
                  aria-label={`Descripción del artículo ${i + 1}`}
                  className={cn(inputClass, "mt-0", descBad && "border-red-400")}
                />
                <input
                  value={d.specs}
                  onChange={(e) => update(it.id, { specs: e.target.value })}
                  placeholder="Especificaciones"
                  aria-label={`Especificaciones del artículo ${i + 1}`}
                  className={cn(inputClass, "mt-0")}
                />
              </div>
              <div className="shrink-0 text-right">
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={d.quantity}
                  onChange={(e) => update(it.id, { quantity: e.target.value })}
                  aria-label={`Cantidad del artículo ${i + 1}`}
                  className={cn(qtyInputClass, "sm:min-h-9", qtyBad && "border-red-400 text-red-700")}
                />
                {qtyChanged && <p className={`${numClass} mt-1 text-xs text-slate-500 line-through`}>{it.quantity}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {invalid && <p className="mt-1 text-xs text-red-600">Cada artículo necesita descripción y una cantidad mayor a 0</p>}
      {tried && !invalid && changed.length === 0 && <p className="mt-1 text-xs text-red-600">No hay cambios</p>}

      <textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Motivo *"
        aria-label="Motivo de la corrección"
        rows={2}
        className={cn("mt-4 w-full border px-3 py-2 text-sm", tried && !reason.trim() ? "border-red-400" : "border-slate-300")}
      />
      {tried && !reason.trim() && <p className="mt-1 text-xs text-red-600">Falta el motivo</p>}

      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={close} disabled={loading}>
          Volver
        </Button>
        <Button onClick={handleSubmit} loading={loading} disabled={changed.length === 0}>
          Guardar corrección
        </Button>
      </div>
    </Modal>
  );
}

// Faltante del proveedor: lo aprobado no llega completo (el proveedor solo tenía una parte).
// Compras indica qué no se entrega, baja el monto y, si quiere, pide lo que falta en una SIC nueva.
function ShortfallModal({
  open,
  onClose,
  sicId,
  items,
  orders,
  savedAmount,
  currency,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  sicId: string;
  items: EditItem[];
  orders: SicOrder[];
  savedAmount: number | null;
  currency: "ARS" | "USD";
  onDone: (withChild: boolean) => void;
}) {
  const [missing, setMissing] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState("");
  // Con montos por OC, el nuevo monto se carga en cada OC que tiene faltante.
  const [orderAmounts, setOrderAmounts] = useState<Record<string, string>>({});
  const [createChild, setCreateChild] = useState(true);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);

  // Solo los artículos que todavía esperan algo: lo ya recibido no puede faltar.
  const pending = items.filter((it) => remainingQty(it) > 0);
  const rows = pending
    .map((it) => ({ item_id: it.id, missing_quantity: Number(missing[it.id] || 0) }))
    .filter((r) => r.missing_quantity > 0);
  const overPending = pending.some((it) => Number(missing[it.id] || 0) > remainingQty(it));
  const amountNum = Number(amount);
  const byOrder = orders.some((o) => o.amount !== null);
  const multiOrder = orders.filter((o) => o.status !== "anulada").length > 1;
  const affectedOrders = byOrder
    ? orders.filter((o) => o.amount !== null && rows.some((r) => items.find((it) => it.id === r.item_id)?.orderId === o.id))
    : [];
  const orderAmountOk = (o: SicOrder) => {
    const v = orderAmounts[o.id] ?? "";
    return v !== "" && Number(v) > 0 && Number(v) <= (o.amount ?? 0);
  };
  const needsAmount = savedAmount !== null && !byOrder;
  const amountOk = byOrder
    ? affectedOrders.every(orderAmountOk)
    : !needsAmount || (amount !== "" && amountNum > 0 && amountNum <= (savedAmount ?? 0));
  const newTotal = byOrder
    ? orders.reduce((acc, o) => acc + (affectedOrders.includes(o) ? Number(orderAmounts[o.id] || 0) : o.amount ?? 0), 0)
    : amountNum;
  const total = rows.reduce((acc, r) => acc + r.missing_quantity, 0);

  const qtyError = overPending ? "Hay más de lo pendiente" : tried && rows.length === 0 ? "Cargá cuánto no llega" : undefined;
  const amountError =
    needsAmount && (tried || amount !== "") && !amountOk
      ? amount === "" || amountNum <= 0
        ? "Falta el monto"
        : `No puede superar ${formatAmount(savedAmount, currency)}`
      : undefined;

  function reset() {
    setMissing({});
    setAmount("");
    setOrderAmounts({});
    setCreateChild(true);
    setNote("");
    setTried(false);
  }
  // Cerrar sin registrar descarta lo cargado: al reabrir arranca limpio. Mientras guarda no se cierra.
  function close() {
    if (loading) return;
    reset();
    onClose();
  }

  async function handleSubmit() {
    setTried(true);
    if (rows.length === 0 || overPending || !amountOk) return;
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("register_shortfall", {
      p_sic_id: sicId,
      p_items: rows,
      ...(needsAmount ? { p_new_amount: amountNum } : {}),
      ...(byOrder && affectedOrders.length > 0
        ? { p_order_amounts: affectedOrders.map((o) => ({ order_id: o.id, amount: Number(orderAmounts[o.id]) })) }
        : {}),
      p_create_child: createChild,
      p_note: note.trim() || undefined,
    });
    setLoading(false);
    if (error) {
      notify.error("No se pudo completar la acción", error.message);
      return;
    }
    reset();
    onDone(createChild);
  }

  return (
    <Modal open={open} onClose={close} title="Faltante del proveedor" className="sm:max-w-lg">
      <table className="mt-4 w-full text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="pb-1.5 font-normal">Artículo</th>
            <th className="whitespace-nowrap pb-1.5 pr-3 text-right font-normal">Pendiente</th>
            <th className="whitespace-nowrap pb-1.5 text-right font-normal">No llega</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {pending.map((it) => {
            const remaining = remainingQty(it);
            const over = Number(missing[it.id] || 0) > remaining;
            return (
              <tr key={it.id}>
                <td className="py-2 pr-2 text-slate-800 [overflow-wrap:anywhere]">{it.description}</td>
                <td className={`${numClass} py-2 pr-3 text-right text-slate-600`}>{remaining}</td>
                <td className="py-2 text-right">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    max={remaining}
                    value={missing[it.id] ?? ""}
                    onChange={(e) => setMissing({ ...missing, [it.id]: e.target.value })}
                    placeholder="0"
                    aria-label={`No se entregan de ${it.description}`}
                    className={cn(qtyInputClass, over && "border-red-400 text-red-700")}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {qtyError && <p className="mt-1 text-xs text-red-600">{qtyError}</p>}

      {needsAmount && (
        <>
          <label className="mt-5 block text-[13px] text-slate-500" htmlFor="faltante-monto">
            Nuevo monto <span className="text-red-600">*</span>
          </label>
          <input
            id="faltante-monto"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            max={savedAmount ?? undefined}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={formatAmount(savedAmount, currency)}
            className={cn(inputClass, amountError && "border-red-400")}
          />
          {amountError && <p className="mt-1 text-xs text-red-600">{amountError}</p>}
        </>
      )}

      {affectedOrders.map((o) => {
        const v = orderAmounts[o.id] ?? "";
        const err =
          (tried || v !== "") && !orderAmountOk(o)
            ? v === "" || Number(v) <= 0
              ? "Falta el monto"
              : `No puede superar ${formatAmount(o.amount, currency)}`
            : undefined;
        return (
          <div key={o.id}>
            <label className="mt-5 block text-[13px] text-slate-500" htmlFor={`faltante-monto-${o.id}`}>
              Nuevo monto{multiOrder ? ` · ${orderLabel(o)}` : ""} <span className="text-red-600">*</span>
            </label>
            <input
              id={`faltante-monto-${o.id}`}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              max={o.amount ?? undefined}
              value={v}
              onChange={(e) => setOrderAmounts({ ...orderAmounts, [o.id]: e.target.value })}
              placeholder={formatAmount(o.amount, currency)}
              className={cn(inputClass, err && "border-red-400")}
            />
            {err && <p className="mt-1 text-xs text-red-600">{err}</p>}
          </div>
        );
      })}

      <label className="mt-4 flex min-h-11 items-center gap-2.5 text-sm text-slate-800 sm:min-h-0">
        <input
          type="checkbox"
          checked={createChild}
          onChange={(e) => setCreateChild(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 accent-slate-900"
        />
        Crear SIC con lo que falta
      </label>

      <CommentField value={note} onChange={setNote} showAudience className="mt-3" />

      {/* Resumen en datos, no en frases: qué va a pasar al registrar. */}
      {total > 0 && !overPending && (
        <p className={`${numClass} mt-4 text-xs text-slate-500`}>
          {plural(total, "unidad", "unidades")} menos
          {(needsAmount || affectedOrders.length > 0) && amountOk ? ` · ${formatAmount(newTotal, currency)}` : ""}
          {createChild ? " · SIC nueva" : ""}
        </p>
      )}

      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={close} disabled={loading}>
          Cancelar
        </Button>
        <Button onClick={handleSubmit} loading={loading}>
          Registrar faltante
        </Button>
      </div>
    </Modal>
  );
}

// Una OC por emitir: número, archivo y si es un servicio. Con varias OC, cada una se emite cuando Compras la tiene.
function IssueOrderRow({
  order,
  multi,
  providerRequired,
  currency,
  itemCount,
  providers,
  canAddProviders,
  currentUserId,
  onProviderCreated,
  takenProviderIds,
  file,
  disabled,
  loading,
  onUpload,
  onDelete,
  onIssue,
}: {
  order: SicOrder;
  multi: boolean;
  // En compra directa el proveedor es opcional.
  providerRequired: boolean;
  currency: "ARS" | "USD";
  itemCount: number;
  providers: { id: string; name: string }[];
  canAddProviders: boolean;
  currentUserId: string;
  onProviderCreated: (p: { id: string; name: string }) => void;
  takenProviderIds: string[];
  file?: SicFile;
  disabled: boolean;
  loading: boolean;
  onUpload: (file: File) => void;
  onDelete: (file: SicFile) => void;
  onIssue: (data: { poNumber: string; isService: boolean; providerId: string | null }) => void;
}) {
  const [poNumber, setPoNumber] = useState(order.poNumber ?? "");
  const [isService, setIsService] = useState(order.isService);
  const [providerId, setProviderId] = useState("");
  const [tried, setTried] = useState(false);
  // OC sin proveedor: anteriores a las OC por proveedor, o compra directa sin proveedor. Se completa al emitir.
  const needsProvider = !order.providerId;
  const providerError = tried && needsProvider && providerRequired && !providerId ? "Elegí el proveedor" : undefined;

  return (
    <div>
      {multi && (
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <span className="min-w-0 text-sm font-medium text-slate-900 [overflow-wrap:anywhere]">{orderLabel(order)}</span>
          <span className={`${numClass} shrink-0 text-xs text-slate-500`}>
            {plural(itemCount, "artículo", "artículos")}
            {order.amount !== null ? ` · ${formatAmount(order.amount, currency)}` : ""}
          </span>
        </div>
      )}
      <Badge tone="neutral" size="sm" className="mb-2">
        {PURCHASE_TYPE_LABEL[order.purchaseType]}
      </Badge>
      {needsProvider && (
        <>
          <div className="-mt-1 mb-2">
            <ProviderPicker
              providers={providers.filter((p) => !takenProviderIds.includes(p.id))}
              value={providerId}
              onChange={setProviderId}
              ariaLabel="Proveedor de la orden de compra"
              placeholder={providerRequired ? "Buscar proveedor *" : "Buscar proveedor (opcional)"}
              invalid={!!providerError}
              canAdd={canAddProviders}
              currentUserId={currentUserId}
              existingNames={providers.map((p) => p.name)}
              onCreated={(p) => onProviderCreated({ id: p.id, name: p.name })}
            />
            {providerError && <p className="mt-1 text-xs text-red-600">{providerError}</p>}
          </div>
        </>
      )}
      <FileRow disabled={disabled} label="Archivo" file={file} onUpload={onUpload} onDelete={onDelete} />
      <input
        value={poNumber}
        onChange={(e) => setPoNumber(e.target.value)}
        placeholder="N° de orden"
        aria-label={multi ? `Número de la OC de ${orderLabel(order)}` : "Número de orden de compra"}
        className={inputClass}
      />
      <div className="mt-3 flex items-center gap-2">
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={isService}
            onChange={(e) => setIsService(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
          />
          <span>Es un servicio</span>
        </label>
        <InfoTip>No pasa por Pañol: lo recibe Compras.</InfoTip>
      </div>
      <div className="mt-3">
        <Btn
          onClick={() => {
            setTried(true);
            if (needsProvider && providerRequired && !providerId) return;
            onIssue({ poNumber: poNumber.trim(), isService, providerId: needsProvider && providerId ? providerId : null });
          }}
          loading={loading}
        >
          {multi ? "Emitir esta OC" : "Emitir orden de compra"}
        </Btn>
      </div>
    </div>
  );
}

function RecepcionEditor({
  sicId,
  orderId,
  title,
  items,
  isService,
  showAudience,
  remitoFiles,
  onUploadRemito,
  filesDisabled,
  facturaFiles,
  onUploadFactura,
  onDeleteFile,
  onDone,
}: {
  sicId: string;
  // OC que se recibe (cada proveedor entrega por separado). Sin OC: la SIC entera (datos anteriores).
  orderId?: string;
  // Proveedor, cuando la SIC tiene varias OC.
  title?: string;
  items: EditItem[];
  isService: boolean;
  showAudience: boolean;
  remitoFiles: SicFile[];
  onUploadRemito: (files: File[]) => void;
  filesDisabled?: boolean;
  // Solo Compras/admin: Pañol no ve ni sube facturas.
  facturaFiles?: SicFile[];
  onUploadFactura: (files: File[]) => void;
  onDeleteFile: (file: SicFile) => void;
  onDone: () => void;
}) {
  // Arranca con lo pendiente cargado: el caso común es que llegue todo.
  const [qty, setQty] = useState<Record<string, string>>(
    Object.fromEntries(items.map((it) => [it.id, String(remainingQty(it))]))
  );
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [loading, setLoading] = useState(false);

  const deliveries = items
    .map((it) => ({ item_id: it.id, quantity_received: Number(qty[it.id] || 0) }))
    .filter((d) => d.quantity_received > 0);
  const overPending = items.some((it) => Number(qty[it.id] || 0) > remainingQty(it));
  const qtyError = isService
    ? undefined
    : overPending
      ? "Hay más de lo pendiente"
      : tried && deliveries.length === 0
        ? "Cargá cuánto llegó"
        : undefined;
  const remitoError = tried && remitoFiles.length === 0 ? "Falta el remito" : undefined;

  async function handleSubmit() {
    setTried(true);
    if (remitoFiles.length === 0 || overPending || (!isService && deliveries.length === 0)) return;
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("record_delivery", {
      p_sic_id: sicId,
      p_deliveries: deliveries,
      p_note: note || undefined,
      ...(orderId ? { p_order_id: orderId } : {}),
    });
    setLoading(false);
    if (error) {
      notify.error("No se pudo completar la acción", error.message);
      return;
    }
    onDone();
  }

  return (
    <ActionCard
      title={`${isService ? "Recepción del servicio" : "Recepción"}${title ? ` · ${title}` : ""}`}
      icon={<IconTruck className="h-4 w-4" />}
    >
      {!isService && (
        <>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="pb-1.5 font-normal">Artículo</th>
                <th className="pb-1.5 text-right font-normal">Llega</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((it) => {
                const remaining = remainingQty(it);
                const over = Number(qty[it.id] || 0) > remaining;
                return (
                  <tr key={it.id}>
                    <td className="py-2 pr-3">
                      <span className="block text-slate-800 [overflow-wrap:anywhere]">{it.description}</span>
                      <Avance hecho={it.receivedQuantity} total={it.quantity} faltante={it.cancelledQuantity} className="mt-1" />
                    </td>
                    <td className="py-2 text-right align-top">
                      {remaining <= 0 ? (
                        <IconCheck className="ml-auto mt-1 h-4 w-4 text-emerald-600" />
                      ) : (
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          max={remaining}
                          value={qty[it.id] ?? ""}
                          onChange={(e) => setQty({ ...qty, [it.id]: e.target.value })}
                          placeholder="0"
                          aria-label={`Cantidad que llega de ${it.description}`}
                          className={cn(qtyInputClass, over && "border-red-400 text-red-700")}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {qtyError && <p className="mt-1 text-xs text-red-600">{qtyError}</p>}
        </>
      )}

      <div className={cn("space-y-1.5", !isService && "mt-4")}>
        <MultiFileRow
          disabled={filesDisabled}
          label={isService ? "Conformidad" : "Remito"}
          required
          files={remitoFiles}
          onUpload={onUploadRemito}
          onDelete={onDeleteFile}
          error={remitoError}
        />
        {facturaFiles && (
          <MultiFileRow
            disabled={filesDisabled}
            label="Factura"
            files={facturaFiles}
            onUpload={onUploadFactura}
            onDelete={onDeleteFile}
          />
        )}
      </div>

      <CommentField value={note} onChange={setNote} showAudience={showAudience} single className="mt-4" />

      <Button className="mt-3 w-full" onClick={handleSubmit} loading={loading}>
        {isService ? "Registrar servicio recibido" : "Registrar recepción"}
      </Button>
    </ActionCard>
  );
}


// Formulario de corrección. "observacion": Compras o el jefe la devolvieron y se reenvía.
// "edicion": el solicitante la corrige antes de que Compras la tome (no cambia de estado).
function ObservacionEditor({
  mode,
  sicId,
  editData,
  projects,
  catalog,
  onDone,
  onCancel,
}: {
  mode: "observacion" | "edicion";
  sicId: string;
  editData: EditData;
  projects: { id: string; name: string }[];
  catalog: string[];
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [subject, setSubject] = useState(editData.subject);
  const [projectId, setProjectId] = useState(editData.projectId ?? PROJECT_TALLER);
  const [projectNodeId, setProjectNodeId] = useState<string | null>(editData.projectNodeId);
  const [neededByDate, setNeededByDate] = useState(editData.neededByDate ?? "");
  const [items, setItems] = useState<ItemDraft[]>(
    editData.items.length > 0
      ? editData.items.map((it) => ({
          id: it.id,
          description: it.description,
          quantity: String(it.quantity),
          specs: it.specs ?? "",
          referenceLink: it.referenceLink ?? "",
          file: null,
          existingFileName: it.existingFileName,
          existingFileId: it.existingFileId,
          existingFilePath: it.existingFilePath,
          reviewNote: it.reviewNote,
          requiresQualityCert: it.requiresQualityCert,
        }))
      : [{ ...EMPTY_ITEM }]
  );
  const [loading, setLoading] = useState(false);

  // El primer envío del formulario (ya validado) pide confirmación; el guardado real ocurre en save().
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setConfirming(true);
  }

  async function save() {
    setLoading(true);

    const supabase = createClient();
    const payloadItems = items.map((it) => ({
      id: it.id ?? null,
      description: it.description,
      quantity: Number(it.quantity),
      specs: it.specs || null,
      reference_link: it.referenceLink || null,
      requires_quality_cert: it.requiresQualityCert,
    }));

    const { data: sic, error: updateError } = await supabase.rpc("update_sic_details", {
      p_sic_id: sicId,
      p_subject: subject,
      p_project_id: projects.length > 0 && projectId !== PROJECT_TALLER ? projectId || null : null,
      p_needed_by_date: neededByDate,
      p_items: payloadItems,
      p_project_node_id: projectNodeId,
      // Solo si se cambió: así una SIC cuyo ítem quedó dado de baja se puede seguir editando (la base lo conserva).
      p_set_project_node: projectNodeId !== editData.projectNodeId,
    });

    if (updateError || !sic) {
      notify.error("No se pudo guardar", updateError?.message);
      setLoading(false);
      setConfirming(false);
      return;
    }

    const { data: newItems } = await supabase
      .from("sic_items")
      .select("id, position")
      .eq("sic_id", sicId)
      .eq("review_status", "activo")
      .order("position", { ascending: true });

    const failedFiles: string[] = [];
    if (newItems) {
      for (let i = 0; i < items.length; i++) {
        const file = items[i].file;
        const itemRow = newItems[i];
        if (!file || !itemRow) continue;
        const previous = items[i];
        if (previous.existingFileId && previous.existingFilePath) {
          await supabase.storage.from("sic-files").remove([previous.existingFilePath]);
          await supabase.rpc("delete_sic_file", { p_file_id: previous.existingFileId });
        }
        const path = `${sicId}/referencia/${itemRow.id}/${sanitizeFileName(file.name)}`;
        const { error: upErr } = await supabase.storage
          .from("sic-files")
          .upload(path, file, { contentType: file.type || "application/octet-stream" });
        if (upErr) {
          failedFiles.push(file.name);
          continue;
        }
        const { error: attachErr } = await supabase.rpc("attach_file", {
          p_sic_id: sicId,
          p_file_type: "referencia",
          p_storage_path: path,
          p_file_name: file.name,
          p_item_id: itemRow.id,
        });
        if (attachErr) failedFiles.push(file.name);
      }
    }

    setLoading(false);
    if (failedFiles.length > 0) {
      notify.error(
        mode === "edicion" ? "La SIC se guardó, pero no se pudo subir un archivo" : "La SIC se reenvió, pero no se pudo subir un archivo",
        `${failedFiles.join(", ")}. Podés volver a editarla para adjuntarlo.`
      );
    }
    onDone();
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-amber-300 bg-amber-50 p-5">
      <h2 className="text-sm font-semibold text-slate-900">{mode === "edicion" ? "Editar solicitud" : "Corregir y reenviar"}</h2>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-medium text-slate-700">Asunto</label>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
            className={inputClass}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">Necesaria para</label>
          <input
            type="date"
            value={neededByDate}
            onChange={(e) => setNeededByDate(e.target.value)}
            required
            className={inputClass}
          />
        </div>
      </div>

      {projects.length > 1 && (
        <div className="mt-3">
          <label className="block text-xs font-medium text-slate-700">Proyecto</label>
          <select
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setProjectNodeId(null);
            }}
            required
            className={inputClass}
          >
            <option value={PROJECT_TALLER}>Taller</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="mt-3">
        <ObraItemPicker
          projectId={projectId && projectId !== PROJECT_TALLER ? projectId : null}
          value={projectNodeId}
          onChange={setProjectNodeId}
        />
      </div>

      <div className="mt-4">
        <ItemsEditor items={items} onChange={setItems} catalog={catalog} />
      </div>

      {confirming ? (
        <div className="mt-4 rounded-lg border border-amber-300 bg-surface p-4" role="alertdialog" aria-label="Confirmar cambios">
          <p className="text-sm font-semibold text-slate-900">
            {mode === "edicion" ? "¿Guardar los cambios?" : "¿Reenviar la SIC corregida?"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {mode === "edicion"
              ? "Revisá que esté todo bien: Compras va a ver la versión nueva. Mientras no la tome, la podés volver a editar."
              : "Revisá que esté todo bien antes de reenviarla."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={save} loading={loading}>
              {loading ? "Guardando…" : mode === "edicion" ? "Sí, guardar" : "Sí, reenviar"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={loading}>
              Seguir editando
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="submit">{mode === "edicion" ? "Guardar cambios" : "Guardar y reenviar"}</Button>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              Cancelar
            </Button>
          )}
        </div>
      )}
    </form>
  );
}

type ItemDecision = "aceptar" | "observar" | "rechazar";

const DECISION_STYLES: Record<ItemDecision, { label: string; active: string }> = {
  aceptar: { label: "Aprobar", active: "bg-emerald-600 text-white border-emerald-600" },
  observar: { label: "Observar", active: "bg-amber-500 text-white border-amber-500" },
  rechazar: { label: "Rechazar", active: "bg-red-600 text-white border-red-600" },
};

function ItemReviewPanel({
  sicId,
  items,
  stage,
  onDone,
}: {
  sicId: string;
  items: EditItem[];
  stage: "jefe" | "compras";
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, ItemDecision>>(
    Object.fromEntries(items.map((it) => [it.id, "aceptar" as ItemDecision]))
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [generalNote, setGeneralNote] = useState("");
  const [loading, setLoading] = useState(false);

  const count = (d: ItemDecision) => items.filter((it) => decisions[it.id] === d).length;
  const nAcc = count("aceptar");
  const nObs = count("observar");
  const nRej = count("rechazar");
  const missingNote = items.some((it) => decisions[it.id] !== "aceptar" && !(notes[it.id] ?? "").trim());

  let consequence: string;
  if (nAcc === 0 && nObs === 0) consequence = "Todos rechazados: la SIC queda rechazada.";
  else if (nAcc === 0) consequence = "Sin aprobados: la SIC vuelve entera al solicitante para que la corrija.";
  else if (nObs > 0)
    consequence = `La SIC sigue con ${plural(nAcc, "aprobado", "aprobados")}. ${plural(nObs, "observado pasa", "observados pasan")} a una SIC nueva para corregir${
      nRej > 0 ? `; ${plural(nRej, "rechazado queda tachado", "rechazados quedan tachados")}` : ""
    }.`;
  else if (nRej > 0) consequence = `La SIC sigue con ${plural(nAcc, "aprobado", "aprobados")}; ${plural(nRej, "rechazado queda tachado y no se compra", "rechazados quedan tachados y no se compran")}.`;
  else consequence = stage === "jefe" ? "Todos aprobados: la SIC pasa a Compras." : "Todos aprobados: la SIC pasa a cotización.";

  async function submit() {
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("review_sic_items", {
      p_sic_id: sicId,
      p_decisions: items.map((it) => ({
        item_id: it.id,
        decision: decisions[it.id],
        note: decisions[it.id] === "aceptar" ? null : (notes[it.id] ?? "").trim(),
      })),
      p_note: generalNote.trim() || null,
    });
    setLoading(false);
    if (error) {
      notify.error("No se pudo completar la acción", error.message);
      return;
    }
    onDone();
  }

  if (!open) {
    return (
      <div className="mt-4 border-t border-slate-100 pt-3">
        <Button variant="link" onClick={() => setOpen(true)}>
          Revisar artículo por artículo
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg bg-slate-50 p-3">
      <div className="flex items-center justify-between">
        <p className={eyebrowClass}>Revisión por artículo</p>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cerrar
        </Button>
      </div>
      <div className="mt-3 divide-y divide-slate-200">
        {items.map((it, i) => {
          const d = decisions[it.id];
          return (
            <div key={it.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-800">
                  <span className="text-slate-400">{i + 1}.</span> {it.description}{" "}
                  <span className="text-slate-400">— {it.quantity}</span>
                </p>
                <div className="flex gap-1">
                  {(Object.keys(DECISION_STYLES) as ItemDecision[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setDecisions({ ...decisions, [it.id]: k })}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                        d === k ? DECISION_STYLES[k].active : "border-slate-300 bg-surface text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {DECISION_STYLES[k].label}
                    </button>
                  ))}
                </div>
              </div>
              {d !== "aceptar" && (
                <input
                  value={notes[it.id] ?? ""}
                  onChange={(e) => setNotes({ ...notes, [it.id]: e.target.value })}
                  placeholder={d === "observar" ? "Qué corregir *" : "Motivo *"}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              )}
            </div>
          );
        })}
      </div>
      <textarea
        value={generalNote}
        onChange={(e) => setGeneralNote(e.target.value)}
        placeholder="Comentario"
        rows={2}
        className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />
      <p className="mt-3 text-xs font-medium text-slate-600">
        {plural(nAcc, "aprobado", "aprobados")} · {plural(nObs, "observado", "observados")} · {plural(nRej, "rechazado", "rechazados")}
      </p>
      <p className="mt-1 text-xs text-slate-500">{consequence}</p>
      <div className="mt-3">
        <Btn onClick={submit} loading={loading} disabled={missingNote}>
          Confirmar revisión
        </Btn>
      </div>
      {missingNote && <p className="mt-2 text-xs text-red-600">Falta el motivo de algún artículo</p>}
    </div>
  );
}

// Sección de un panel de acción (dentro de una tarjeta): ícono + título corto, sin aclaraciones.
function ActionCard({ title, icon, children }: { title: string; icon?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        {icon && <span className="text-slate-500">{icon}</span>}
        {title}
      </h2>
      {children && <div className="mt-3 text-sm">{children}</div>}
    </section>
  );
}

function Btn({
  children,
  onClick,
  loading,
  disabled,
  variant = "primary",
}: {
  children: React.ReactNode;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: "primary" | "danger" | "warning";
}) {
  return (
    <Button variant={variant} onClick={onClick} loading={loading} disabled={disabled}>
      {children}
    </Button>
  );
}

// Campo chico de cantidad dentro de una tabla (recepción, faltante).
const qtyInputClass =
  "min-h-11 w-20 rounded-md border border-slate-300 bg-surface px-2 py-1 text-right text-sm tabular-nums sm:min-h-8";

// Comentario: placeholder de una palabra. `showAudience` suma un ojo: lo que se escribe lo lee el taller en el historial.
function CommentField({
  value,
  onChange,
  showAudience = false,
  single = false,
  error,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  showAudience?: boolean;
  /** Una línea (recepción) en vez de dos. */
  single?: boolean;
  error?: string;
  className?: string;
}) {
  const fieldClass = cn(
    "w-full rounded-lg border px-3 py-2 text-sm",
    showAudience && "pr-10",
    error ? "border-red-400" : "border-slate-300"
  );
  return (
    <div className={className}>
      <div className="relative">
        {single ? (
          <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Comentario" aria-label="Comentario" className={cn(fieldClass, "min-h-11 sm:min-h-9")} />
        ) : (
          <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder="Comentario" aria-label="Comentario" rows={2} className={fieldClass} />
        )}
        {showAudience && (
          <span className={cn("absolute right-3", single ? "top-1/2 -translate-y-1/2" : "top-2.5")}>
            <InfoTip label="Quién lo ve" icon={<IconEye className="h-4 w-4" />}>
              Lo ve el taller: sin montos ni proveedores.
            </InfoTip>
          </span>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

// Adjuntos como chips: rótulo, un chip por archivo (clip + nombre + ×) y un botón para subir. Admite soltar archivos.
function FileChips({
  label,
  required,
  files,
  onPick,
  onDelete,
  onDropFiles,
  multiple,
  disabled,
  error,
  dropText,
}: {
  label: string;
  required?: boolean;
  files: SicFile[];
  onPick: (files: File[]) => void;
  onDelete: (file: SicFile) => void;
  onDropFiles: (files: File[]) => void;
  multiple: boolean;
  disabled: boolean;
  error?: string;
  dropText?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { isDragging, dropProps } = useFileDrop({ onFiles: onDropFiles, multiple, disabled });
  return (
    <div {...dropProps} className="relative rounded-md">
      {isDragging && <DropOverlay text={dropText} />}
      <div className="flex min-h-8 flex-wrap items-center gap-1.5">
        <span className="mr-1 min-w-[4.5rem] text-[13px] text-slate-500 [overflow-wrap:anywhere]">
          {label}
          {required && <span className="text-red-600"> *</span>}
        </span>
        {files.map((f) => (
          <span
            key={f.id}
            className="inline-flex max-w-[13rem] items-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-0.5 pl-1.5 pr-0.5 text-xs text-slate-800"
          >
            <IconClip className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate" title={f.file_name}>
              {f.file_name}
            </span>
            <button
              type="button"
              onClick={() => onDelete(f)}
              disabled={disabled}
              aria-label={`Quitar ${f.file_name}`}
              className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-900 disabled:opacity-50"
            >
              <IconX className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          type="file"
          multiple={multiple}
          className="hidden"
          onChange={(e) => {
            const fs = Array.from(e.target.files ?? []);
            if (fs.length === 0) return;
            onPick(fs);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          aria-label={`Subir ${label.toLowerCase()}`}
          title={`Subir ${label.toLowerCase()}`}
          className={cn(
            "press inline-flex h-11 w-11 items-center justify-center rounded-md border border-dashed text-slate-500 hover:border-slate-400 hover:text-slate-900 disabled:opacity-50 sm:h-7 sm:w-7",
            error ? "border-red-400" : "border-slate-300"
          )}
        >
          <IconUpload className="h-4 w-4" />
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function MultiFileRow({
  label,
  required,
  files,
  onUpload,
  onDelete,
  disabled = false,
  error,
}: {
  label: string;
  required?: boolean;
  files: SicFile[];
  onUpload: (files: File[]) => void;
  onDelete: (file: SicFile) => void;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <FileChips
      label={label}
      required={required}
      files={files}
      onPick={onUpload}
      onDropFiles={onUpload}
      onDelete={onDelete}
      multiple
      disabled={disabled}
      error={error}
    />
  );
}

// Un solo archivo: subir otro (con el botón o soltándolo) reemplaza al anterior.
function FileRow({
  label,
  file,
  onUpload,
  onDelete,
  disabled = false,
}: {
  label: string;
  file?: SicFile;
  onUpload: (file: File) => void;
  onDelete: (file: SicFile) => void;
  disabled?: boolean;
}) {
  const replaceWith = (fs: File[]) => {
    if (file) onDelete(file);
    onUpload(fs[0]);
  };
  return (
    <FileChips
      label={label}
      files={file ? [file] : []}
      onPick={replaceWith}
      onDropFiles={replaceWith}
      onDelete={onDelete}
      multiple={false}
      disabled={disabled}
      dropText={file ? "Soltá para reemplazar" : "Soltá para subir"}
    />
  );
}
