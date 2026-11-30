"use client";

import { inputClass, eyebrowClass } from "@/lib/ui";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import InfoTip from "@/components/ui/InfoTip";
import { IconCheck } from "@/components/icons";
import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { notify } from "@/lib/notify";
import { useConfirm } from "@/components/ui/ConfirmProvider";
import ObraItemPicker from "@/components/obras/ObraItemPicker";
import ItemsEditor, { EMPTY_ITEM, type ItemDraft } from "@/components/ItemsEditor";
import EmptyState from "@/components/ui/EmptyState";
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
  allProviders,
}: {
  sicId: string;
  status: SicStatus;
  role: UserRole;
  isRequester: boolean;
  isAreaBoss: boolean;
  // Formulario de edición abierto (?editar=1): solo antes de que Compras la acepte.
  editing: boolean;
  catalog: string[];
  existingFiles: SicFile[];
  editData: EditData;
  projects: { id: string; name: string }[];
  purchaseType: "normal" | "cuenta_corriente" | "directa";
  finalAmount: number | null;
  currency: "ARS" | "USD";
  isService: boolean;
  currentAccountProviders: { id: string; name: string }[];
  allProviders: { id: string; name: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [finalAmount, setFinalAmount] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [poIsService, setPoIsService] = useState(false);
  const [ccProviderId, setCcProviderId] = useState("");
  const [directAmount, setDirectAmount] = useState("");
  const [directProviderId, setDirectProviderId] = useState("");
  const [ccAmount, setCcAmount] = useState(savedAmount !== null ? String(savedAmount) : "");
  const comparacionInput = useRef<HTMLInputElement>(null);
  const ordenInput = useRef<HTMLInputElement>(null);

  const findFile = (type: SicFileType) => existingFiles.find((f) => f.file_type === type);
  const hasFactura = !!findFile("factura");
  const isCurrentAccount = purchaseType === "cuenta_corriente";
  const isDirect = purchaseType === "directa";
  const isCompras = ["compras", "admin"].includes(role);

  async function uploadFile(file: File, fileType: SicFileType, itemId?: string) {
    const supabase = createClient();
    const path = `${sicId}/${fileType}/${Date.now()}-${sanitizeFileName(file.name)}`;
    const { error: upErr } = await supabase.storage
      .from("sic-files")
      .upload(path, file, { contentType: file.type || "application/octet-stream" });
    if (upErr) throw upErr;
    const { error: rpcErr } = await supabase.rpc("attach_file", {
      p_sic_id: sicId,
      p_file_type: fileType,
      p_storage_path: path,
      p_file_name: file.name,
      ...(itemId ? { p_item_id: itemId } : {}),
    });
    if (rpcErr) throw rpcErr;
  }

  // Varios archivos (arrastrados juntos o elegidos juntos): se suben en fila dentro de una sola acción.
  async function uploadFiles(files: File[], fileType: SicFileType, itemId?: string) {
    let done = 0;
    for (const f of files) {
      try {
        await uploadFile(f, fileType, itemId);
        done += 1;
      } catch (e) {
        if (done > 0) router.refresh();
        const msg = e instanceof Error ? e.message : (e as { message?: string })?.message ?? "Ocurrió un error";
        return { error: { message: files.length > 1 ? `${msg} (se subieron ${done} de ${files.length})` : msg } };
      }
    }
    return { error: null };
  }

  async function deleteFile(file: SicFile) {
    const supabase = createClient();
    await supabase.storage.from("sic-files").remove([file.storage_path]);
    return supabase.rpc("delete_sic_file", { p_file_id: file.id });
  }

  async function run(action: () => Promise<{ error: { message: string } | null }>) {
    setLoading(true);
    try {
      const { error } = await action();
      if (error) {
        notify.error("No se pudo completar la acción", error.message);
        return;
      }
      setNote("");
      notify.success("Cambios guardados");
      router.refresh();
    } catch (e) {
      notify.error("No se pudo completar la acción", e instanceof Error ? e.message : "Ocurrió un error");
    } finally {
      setLoading(false);
    }
  }

  const supabase = createClient();
  const NoteBox = (
    <>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={isCompras ? "Comentario (opcional). No escribas montos ni proveedores: el recorrido lo ve el taller." : "Comentario (opcional)"}
        rows={2}
        className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />
    </>
  );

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

  const CurrentAccountBlock = (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className={eyebrowClass}>Cuenta corriente</p>
      {currentAccountProviders.length === 0 ? (
        <p className="mt-2 text-xs text-amber-600">
          Ningún proveedor tiene cuenta corriente habilitada. Marcalo desde Proveedores → Editar datos.
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            value={ccProviderId}
            onChange={(e) => setCcProviderId(e.target.value)}
            className="max-w-full rounded-lg border border-slate-300 bg-sheet px-3 py-2 text-sm"
          >
            <option value="">Proveedor…</option>
            {currentAccountProviders.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Btn
            onClick={() =>
              run(() =>
                supabase.rpc("classify_sic_current_account", {
                  p_sic_id: sicId,
                  p_provider_id: ccProviderId,
                  p_note: note || null,
                })
              )
            }
            loading={loading} disabled={!ccProviderId}
          >
            Aceptar como cuenta corriente
          </Btn>
        </div>
      )}
    </div>
  );

  const DirectBlock = (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className={eyebrowClass}>Compra directa</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="number"
          step="0.01"
          min="0"
          value={directAmount}
          onChange={(e) => setDirectAmount(e.target.value)}
          placeholder="Monto en ARS (obligatorio)"
          className="w-56 max-w-full rounded-lg border border-slate-300 bg-sheet px-3 py-2 text-sm"
        />
        <select
          value={directProviderId}
          onChange={(e) => setDirectProviderId(e.target.value)}
          className="max-w-full rounded-lg border border-slate-300 bg-sheet px-3 py-2 text-sm"
        >
          <option value="">Proveedor (opcional)</option>
          {allProviders.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <Btn
          onClick={() =>
            run(() =>
              supabase.rpc("classify_sic_direct", {
                p_sic_id: sicId,
                p_amount: Number(directAmount),
                ...(directProviderId ? { p_provider_id: directProviderId } : {}),
                p_note: note || null,
              })
            )
          }
          loading={loading} disabled={!directAmount || Number(directAmount) <= 0}
        >
          Aceptar como compra directa
        </Btn>
      </div>
    </div>
  );

  function renderStatusPanel(): React.ReactNode {
  if (status === "enviada" && ["compras", "admin"].includes(role)) {
    return (
      <ActionCard title="Revisión de Compras">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Comentario — obligatorio si pedís corrección"
          rows={2}
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn
            onClick={() => run(() => supabase.rpc("compras_review_sic", { p_sic_id: sicId, p_decision: "aceptar", p_note: note || null }))}
            loading={loading}
          >
            Aceptar
          </Btn>
          <Btn
            variant="warning"
            onClick={() => run(() => supabase.rpc("compras_review_sic", { p_sic_id: sicId, p_decision: "observar", p_note: note || null }))}
            loading={loading} disabled={note.trim().length === 0}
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
        {CurrentAccountBlock}
        {DirectBlock}
      </ActionCard>
    );
  }

  if (status === "pendiente_aprobacion_jefe" && canApproveAsBoss) {
    return (
      <ActionCard title="Aprobación del jefe de área">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Comentario — obligatorio si pedís corrección o rechazás"
          rows={2}
          className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn
            onClick={() => run(() => supabase.rpc("jefe_review_sic", { p_sic_id: sicId, p_decision: "aceptar", p_note: note || null }))}
            loading={loading}
          >
            Aprobar
          </Btn>
          <Btn
            variant="warning"
            onClick={() => run(() => supabase.rpc("jefe_review_sic", { p_sic_id: sicId, p_decision: "observar", p_note: note || null }))}
            loading={loading} disabled={note.trim().length === 0}
          >
            Pedir corrección
          </Btn>
          <Btn
            variant="danger"
            onClick={() => run(() => supabase.rpc("jefe_review_sic", { p_sic_id: sicId, p_decision: "rechazar", p_note: note || null }))}
            loading={loading} disabled={note.trim().length === 0}
          >
            Rechazar
          </Btn>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Rechazar es definitivo.
        </p>
        {editData.items.length > 1 && (
          <ItemReviewPanel items={editData.items} sicId={sicId} stage="jefe" onDone={() => { notify.success("Revisión por ítem registrada"); router.refresh(); }} />
        )}
      </ActionCard>
    );
  }

  if (status === "pendiente_aprobacion_jefe" && isRequester) {
    return (
      <ActionCard title="En revisión del jefe de área" />
    );
  }

  if (status === "en_observacion" && (role === "admin" || isRequester)) {
    return <ObservacionEditor mode="observacion" sicId={sicId} editData={editData} projects={projects} catalog={catalog} onDone={() => { notify.success("SIC corregida y reenviada"); router.refresh(); }} />;
  }

  if (status === "cotizando" && ["compras", "admin"].includes(role)) {
    return (
      <ActionCard title="Cotización y comparación de proveedores">
        <div className="space-y-2 text-sm">
          <MultiFileRow
            disabled={loading}
            label="Cotizaciones (opcional)"
            files={existingFiles.filter((f) => f.file_type === "cotizacion")}
            onUpload={(fs) => run(() => uploadFiles(fs, "cotizacion"))}
            onDelete={(f) => run(() => deleteFile(f))}
          />
          <FileRow
            disabled={loading}
            label="Comparación de precios (opcional)"
            inputRef={comparacionInput}
            file={findFile("comparacion")}
            onUpload={(f) => run(() => uploadFile(f, "comparacion").then(() => ({ error: null })))}
            onDelete={(f) => run(() => deleteFile(f))}
          />
        </div>
        <label className="mt-4 block text-sm font-medium text-slate-700">Monto final elegido</label>
        <input
          type="number"
          step="0.01"
          value={finalAmount}
          onChange={(e) => setFinalAmount(e.target.value)}
          className={inputClass}
        />
        {NoteBox}
        <div className="mt-3">
          <Btn
            onClick={() =>
              run(() =>
                supabase.rpc("submit_quotes", {
                  p_sic_id: sicId,
                  p_final_amount: Number(finalAmount),
                  p_note: note || null,
                })
              )
            }
            loading={loading} disabled={!finalAmount}
          >
            Enviar a validación técnica
          </Btn>
        </div>
        {CurrentAccountBlock}
        {DirectBlock}
      </ActionCard>
    );
  }

  if (status === "pendiente_validacion_tecnica" && canValidateTechnically) {
    return (
      <ActionCard title="Validación técnica">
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
      <ActionCard title="Aprobación de Gerencia">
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

  if (status === "aprobada" && ["compras", "admin"].includes(role)) {
    return (
      <ActionCard title="Emitir orden de compra">
        <FileRow
          disabled={loading}
          label="Orden de compra (opcional)"
          inputRef={ordenInput}
          file={findFile("orden_compra")}
          onUpload={(f) => run(() => uploadFile(f, "orden_compra").then(() => ({ error: null })))}
          onDelete={(f) => run(() => deleteFile(f))}
        />
        <label className="mt-3 block text-sm font-medium text-slate-700">Número de orden (opcional)</label>
        <input
          value={poNumber}
          onChange={(e) => setPoNumber(e.target.value)}
          className={inputClass}
        />
        <div className="mt-3 flex items-center gap-2">
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={poIsService}
              onChange={(e) => setPoIsService(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
            />
            <span>Es un servicio</span>
          </label>
          <InfoTip>No pasa por Pañol: la recepción la registra Compras con el remito o la conformidad.</InfoTip>
        </div>
        {NoteBox}
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn
            onClick={() =>
              run(() =>
                supabase.rpc("issue_po", {
                  p_sic_id: sicId,
                  p_po_number: poNumber || null,
                  p_note: note || null,
                  p_is_service: poIsService,
                })
              )
            }
            loading={loading}
          >
            Emitir orden de compra
          </Btn>
          {(isCurrentAccount || isDirect) && (
            <Btn
              variant="warning"
              onClick={() => run(() => supabase.rpc("revert_sic_to_normal", { p_sic_id: sicId, p_note: note || null }))}
              loading={loading}
            >
              Volver a compra normal
            </Btn>
          )}
        </div>
      </ActionCard>
    );
  }

  // Pañol recibe la mercadería; Compras puede recibir cualquier compra y es quien recibe los servicios.
  if (status === "orden_emitida" && (role === "compras" || role === "admin" || (role === "panol" && !isService))) {
    return (
      <RecepcionEditor
        sicId={sicId}
        items={editData.items}
        isService={isService}
        remitoFiles={existingFiles.filter((f) => f.file_type === "remito")}
        onUploadRemito={(fs) => run(() => uploadFiles(fs, "remito"))}
        filesDisabled={loading}
        facturaFiles={isCompras ? existingFiles.filter((f) => f.file_type === "factura") : undefined}
        onUploadFactura={(fs) => run(() => uploadFiles(fs, "factura"))}
        onDeleteFile={(f) => run(() => deleteFile(f))}
        onDone={() => { notify.success("Recepción registrada"); router.refresh(); }}
      />
    );
  }

  if (status === "recibida" && ["compras", "admin"].includes(role)) {
    return (
      <ActionCard title="Cierre de la SIC">
        <MultiFileRow
          disabled={loading}
          label={isCurrentAccount ? "Facturas (opcional: en cuenta corriente llega mensual)" : "Facturas (obligatoria al menos una)"}
          files={existingFiles.filter((f) => f.file_type === "factura")}
          onUpload={(fs) => run(() => uploadFiles(fs, "factura"))}
          onDelete={(f) => run(() => deleteFile(f))}
        />
        {NoteBox}
        <div className="mt-3">
          <Btn
            onClick={() => run(() => supabase.rpc("close_sic", { p_sic_id: sicId, p_note: note || null }))}
            loading={loading} disabled={(isCurrentAccount ? savedAmount === null : !hasFactura)}
          >
            Cerrar SIC
          </Btn>
        </div>
        {isCurrentAccount
          ? savedAmount === null && <p className="mt-2 text-xs text-amber-600">Cargá el monto de la compra antes de cerrar la SIC.</p>
          : !hasFactura && <p className="mt-2 text-xs text-amber-600">Subí la factura antes de cerrar la SIC.</p>}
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

  return (
    <div className="space-y-4">
      {isCurrentAccount && isCompras && ["orden_emitida", "recibida"].includes(status) && (
        <ActionCard title="Monto de la compra, sin IVA (cuenta corriente)">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              step="0.01"
              min="0"
              value={ccAmount}
              onChange={(e) => setCcAmount(e.target.value)}
              placeholder="Monto en ARS"
              className="w-48 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <Btn
              onClick={() =>
                run(() =>
                  supabase.rpc("set_sic_current_account_amount", { p_sic_id: sicId, p_amount: Number(ccAmount), p_note: null })
                )
              }
              loading={loading} disabled={ccAmount === ""}
            >
              {savedAmount === null ? "Guardar monto" : "Actualizar monto"}
            </Btn>
          </div>
        </ActionCard>
      )}
      {renderStatusPanel()}
      {canManageCerts && (
        <ActionCard title="Certificados de calidad">
          <div className="space-y-2">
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
      )}
      {canEditBeforeCompras && (
        <ActionCard title="Editar solicitud">
          <div>
            <Button variant="secondary" onClick={() => router.push(`${pathname}?editar=1`)}>
              Editar solicitud
            </Button>
          </div>
        </ActionCard>
      )}
      {isCompras && !isService && (status === "aprobada" || status === "orden_emitida") && (
        <ShortfallCard
          sicId={sicId}
          items={editData.items}
          savedAmount={savedAmount}
          currency={currency}
          onDone={(withChild) => {
            notify.success("Faltante registrado", withChild ? "Lo que falta quedó en una SIC nueva, lista para cotizar." : undefined);
            router.refresh();
          }}
        />
      )}
      {canCancel && <CancelSicCard sicId={sicId} onDone={() => { notify.success("SIC anulada"); router.refresh(); }} />}
    </div>
  );
}

function CancelSicCard({ sicId, onDone }: { sicId: string; onDone: () => void }) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleCancel() {
    if (!reason.trim()) return;
    if (
      !(await confirm({
        title: "¿Anular esta SIC?",
        description: "Esta acción no se puede deshacer.",
        confirmLabel: "Anular SIC",
        destructive: true,
      }))
    )
      return;
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("cancel_sic", { p_sic_id: sicId, p_note: reason.trim() });
    setLoading(false);
    if (error) {
      notify.error("No se pudo completar la acción", error.message);
      return;
    }
    onDone();
  }

  if (!open) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4">
        <Button variant="link-danger" onClick={() => setOpen(true)}>
          Anular esta SIC
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-5">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold text-red-800">Anular SIC</h2>
        <InfoTip>Queda registrada en el historial, no se elimina.</InfoTip>
      </div>
      <textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Describe la razón"
        rows={2}
        className="mt-3 w-full rounded-lg border border-red-300 px-3 py-2 text-sm"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="danger" onClick={handleCancel} loading={loading} disabled={!reason.trim()}>
          {loading ? "Anulando…" : "Confirmar anulación"}
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

// Faltante del proveedor: lo aprobado no llega completo (el proveedor solo tenía una parte).
// Compras indica qué no se entrega, baja el monto y, si quiere, pide lo que falta en una SIC nueva.
function ShortfallCard({
  sicId,
  items,
  savedAmount,
  currency,
  onDone,
}: {
  sicId: string;
  items: EditItem[];
  savedAmount: number | null;
  currency: "ARS" | "USD";
  onDone: (withChild: boolean) => void;
}) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState("");
  const [createChild, setCreateChild] = useState(true);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);

  const rows = items
    .map((it) => ({ item_id: it.id, missing_quantity: Number(missing[it.id] || 0) }))
    .filter((r) => r.missing_quantity > 0);
  const overPending = items.some((it) => Number(missing[it.id] || 0) > remainingQty(it));
  const amountNum = Number(amount);
  const needsAmount = savedAmount !== null;
  const amountOk = !needsAmount || (amount !== "" && amountNum > 0 && amountNum <= savedAmount);
  const canSubmit = rows.length > 0 && !overPending && amountOk;

  function reset() {
    setOpen(false);
    setMissing({});
    setAmount("");
    setCreateChild(true);
    setNote("");
  }

  async function handleSubmit() {
    if (!canSubmit) return;
    const total = rows.reduce((acc, r) => acc + r.missing_quantity, 0);
    if (
      !(await confirm({
        title: "¿Registrar el faltante?",
        description:
          `${plural(total, "unidad deja", "unidades dejan")} de esperarse. ` +
          (needsAmount ? `El monto final pasa a ${formatAmount(amountNum, currency)}. ` : "") +
          (createChild ? "Se crea una SIC nueva con lo que falta. " : "") +
          "Si ya no queda nada por llegar, la SIC pasa a Recibida.",
        confirmLabel: "Registrar faltante",
      }))
    )
      return;
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("register_shortfall", {
      p_sic_id: sicId,
      p_items: rows,
      ...(needsAmount ? { p_new_amount: amountNum } : {}),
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

  if (!open) {
    return (
      <div className="rounded-xl border border-slate-200 p-4">
        <Button variant="link" onClick={() => setOpen(true)}>
          El proveedor no entrega todo
        </Button>
      </div>
    );
  }

  return (
    <ActionCard
      title="Faltante del proveedor"
      info="Para cuando el proveedor solo tiene una parte de lo aprobado. La cantidad pedida y el monto aprobado quedan guardados en la SIC."
    >
      <p className={eyebrowClass}>Cantidad que no se entrega, por artículo</p>
      <div className="mt-2 space-y-2">
        {items.map((it) => {
          const remaining = remainingQty(it);
          const over = Number(missing[it.id] || 0) > remaining;
          return (
            <div key={it.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
              <div className="min-w-0 text-sm text-slate-700 [overflow-wrap:anywhere]">
                {it.description}
                <span className={`ml-2 text-xs ${over ? "font-medium text-red-600" : "text-slate-400"}`}>
                  ({remaining} pendientes)
                </span>
              </div>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                max={remaining}
                value={missing[it.id] ?? ""}
                onChange={(e) => setMissing({ ...missing, [it.id]: e.target.value })}
                disabled={remaining <= 0}
                placeholder="0"
                aria-label={`No se entregan de ${it.description}`}
                className="min-h-11 w-28 shrink-0 rounded-lg border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50 sm:min-h-9"
              />
            </div>
          );
        })}
      </div>

      {needsAmount && (
        <>
          <label className="mt-4 block text-sm font-medium text-slate-700">Nuevo monto final</label>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            max={savedAmount ?? undefined}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={inputClass}
          />
          <p className={`mt-1 text-xs ${amount !== "" && !amountOk ? "text-red-600" : "text-slate-500"}`}>
            Hoy: {formatAmount(savedAmount, currency)}. Tiene que ser igual o menor.
          </p>
        </>
      )}

      <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={createChild}
          onChange={(e) => setCreateChild(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
        />
        <span>Pedir lo que falta en una SIC nueva (arranca en Compras para cotizar)</span>
      </label>

      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Comentario (opcional). No escribas montos ni proveedores: el recorrido lo ve el taller."
        rows={2}
        className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />

      <div className="mt-3 flex flex-wrap gap-2">
        <Btn onClick={handleSubmit} loading={loading} disabled={!canSubmit}>
          Registrar faltante
        </Btn>
        <Button variant="secondary" onClick={reset} disabled={loading}>
          Cancelar
        </Button>
      </div>
    </ActionCard>
  );
}

function RecepcionEditor({
  sicId,
  items,
  isService,
  remitoFiles,
  onUploadRemito,
  filesDisabled,
  facturaFiles,
  onUploadFactura,
  onDeleteFile,
  onDone,
}: {
  sicId: string;
  items: EditItem[];
  isService: boolean;
  remitoFiles: SicFile[];
  onUploadRemito: (files: File[]) => void;
  filesDisabled?: boolean;
  // Solo Compras/admin: Pañol no ve ni sube facturas.
  facturaFiles?: SicFile[];
  onUploadFactura: (files: File[]) => void;
  onDeleteFile: (file: SicFile) => void;
  onDone: () => void;
}) {
  const [qty, setQty] = useState<Record<string, string>>(
    Object.fromEntries(items.map((it) => [it.id, String(remainingQty(it))]))
  );
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit() {
    setLoading(true);
    const supabase = createClient();
    const deliveries = items
      .map((it) => ({ item_id: it.id, quantity_received: Number(qty[it.id] || 0) }))
      .filter((d) => d.quantity_received > 0);

    const { error } = await supabase.rpc("record_delivery", {
      p_sic_id: sicId,
      p_deliveries: deliveries,
      p_note: note || null,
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
      title={isService ? "Recepción del servicio" : "Recepción de mercadería"}
      info={
        isService
          ? "El servicio se da por recibido completo: no hace falta cargar cantidades."
          : "Si llega menos de lo pedido, cargá solo lo que llegó: la SIC queda abierta hasta recibir el resto. Si el resto no va a llegar, Compras lo registra en «El proveedor no entrega todo»."
      }
    >
      <MultiFileRow
        disabled={filesDisabled}
        label={isService ? "Remito o conformidad del servicio (obligatorio al menos uno)" : "Remitos (obligatorio al menos uno)"}
        files={remitoFiles}
        onUpload={onUploadRemito}
        onDelete={onDeleteFile}
      />
      {facturaFiles && (
        <div className="mt-2">
          <MultiFileRow
            disabled={filesDisabled}
            label="Facturas (opcional en este paso)"
            files={facturaFiles}
            onUpload={onUploadFactura}
            onDelete={onDeleteFile}
          />
        </div>
      )}

      {isService ? null : (
      <div className="mt-4 space-y-2">
        <p className={eyebrowClass}>Cantidad recibida ahora, por artículo</p>
        {items.map((it) => {
          const remaining = remainingQty(it);
          return (
            <div key={it.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
              <div className="min-w-0 text-sm text-slate-700 [overflow-wrap:anywhere]">
                {it.description}
                <span className="ml-2 text-xs text-slate-400">
                  ({it.receivedQuantity}/{it.quantity} recibido{it.cancelledQuantity > 0 ? ` · ${it.cancelledQuantity} no se entregan` : ""})
                </span>
              </div>
              <input
                type="number"
                step="0.01"
                min="0"
                max={remaining}
                value={qty[it.id] ?? ""}
                onChange={(e) => setQty({ ...qty, [it.id]: e.target.value })}
                disabled={remaining <= 0}
                className="w-28 shrink-0 rounded-lg border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50"
              />
            </div>
          );
        })}
      </div>
      )}

      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Comentario (opcional)"
        rows={2}
        className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
      />

      <div className="mt-3">
        <Btn onClick={handleSubmit} loading={loading} disabled={remitoFiles.length === 0}>
          {isService ? "Registrar servicio recibido" : "Marcar como recibida"}
        </Btn>
      </div>
      {remitoFiles.length === 0 && (
        <p className="mt-2 text-xs text-amber-600">
          {isService ? "Subí el remito o la conformidad antes de registrar la recepción." : "Subí al menos un remito antes de registrar la recepción."}
        </p>
      )}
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
        <div className="mt-4 rounded-lg border border-amber-300 bg-sheet p-4" role="alertdialog" aria-label="Confirmar cambios">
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
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={loading}>
              Seguir editando
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="submit">{mode === "edicion" ? "Guardar cambios" : "Guardar y reenviar"}</Button>
          {onCancel && (
            <Button variant="secondary" onClick={onCancel}>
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
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-center justify-between">
        <p className={eyebrowClass}>Revisión por artículo</p>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cerrar
        </Button>
      </div>
      <div className="mt-3 space-y-2">
        {items.map((it, i) => {
          const d = decisions[it.id];
          return (
            <div key={it.id} className="rounded-lg border border-slate-200 bg-sheet p-3">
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
                        d === k ? DECISION_STYLES[k].active : "border-slate-300 bg-sheet text-slate-600 hover:bg-slate-50"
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
                  placeholder={d === "observar" ? "Qué hay que corregir (obligatorio)" : "Motivo del rechazo (obligatorio)"}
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
        placeholder="Comentario general (opcional)"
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
      {missingNote && <p className="mt-2 text-xs text-amber-600">Falta el motivo de algún artículo observado o rechazado.</p>}
    </div>
  );
}

function ActionCard({ title, info, children }: { title: string; info?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <Card title={title} info={info}>{children}</Card>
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

function MultiFileRow({
  label,
  files,
  onUpload,
  onDelete,
  disabled = false,
}: {
  label: string;
  files: SicFile[];
  onUpload: (files: File[]) => void;
  onDelete: (file: SicFile) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { isDragging, dropProps } = useFileDrop({ onFiles: onUpload, multiple: true, disabled });
  return (
    <div {...dropProps} className="relative rounded-lg border border-slate-200 px-3 py-2">
      {isDragging && <DropOverlay />}
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-slate-700 [overflow-wrap:anywhere]">{label}</span>
        <div className="shrink-0">
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? []);
              if (fs.length === 0) return;
              onUpload(fs);
              e.target.value = "";
            }}
          />
          <Button variant="secondary" size="sm" disabled={disabled} onClick={() => inputRef.current?.click()}>
            + Agregar
          </Button>
        </div>
      </div>
      {files.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-1.5 text-emerald-600 [overflow-wrap:anywhere]"><IconCheck className="h-3.5 w-3.5 shrink-0" />{f.file_name}</span>
              <span className="shrink-0">
                <Button variant="link-danger" size="sm" onClick={() => onDelete(f)}>
                  Eliminar
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState size="sm" className="mt-1" title="Todavía no hay archivos." />
      )}
    </div>
  );
}

function FileRow({
  label,
  inputRef,
  file,
  onUpload,
  onDelete,
  disabled = false,
}: {
  label: string;
  inputRef: React.RefObject<HTMLInputElement>;
  file?: SicFile;
  onUpload: (file: File) => void;
  onDelete: (file: SicFile) => void;
  disabled?: boolean;
}) {
  // Soltar equivale a elegir con el botón: si ya había un archivo, se reemplaza.
  const replaceWith = (f: File) => {
    if (file) onDelete(file);
    onUpload(f);
  };
  const { isDragging, dropProps } = useFileDrop({ onFiles: (fs) => replaceWith(fs[0]), disabled });
  return (
    <div {...dropProps} className="relative flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
      {isDragging && <DropOverlay text={file ? "Soltá para reemplazar" : "Soltá para subir"} />}
      <span className="text-slate-700">
        {label}{" "}
        {file && (
          <span className="ml-1 inline-flex flex-wrap items-center gap-1 text-emerald-600">
            <IconCheck className="h-3.5 w-3.5 shrink-0" />
            {file.file_name}{" "}
            <Button variant="link-danger" size="sm" onClick={() => onDelete(file)} className="ml-1">
              Eliminar
            </Button>
          </span>
        )}
      </span>
      <div>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            replaceWith(f);
            e.target.value = "";
          }}
        />
        <Button variant="secondary" size="sm" disabled={disabled} onClick={() => inputRef.current?.click()}>
          {file ? "Reemplazar" : "Subir archivo"}
        </Button>
      </div>
    </div>
  );
}
