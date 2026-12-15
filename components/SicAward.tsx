"use client";

// Adjudicación de la SIC (Compras): una OC por proveedor, cada una con su modalidad (cotización, cuenta corriente
// o compra directa), sus artículos, su monto y su cotización. El panel lateral lista las OC en una línea cada una;
// al tocar una se abre una ventanita con sus datos. Con dos o más OC, la tabla de Artículos suma casillas y la
// columna OC para repartir los artículos. El borrador vive en este contexto, que envuelve la tabla (componente de
// servidor) y el panel (SicActions).

import { createContext, useContext, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { eyebrowClass, inputClass, inputCompactClass, numClass, segmentClass, thClass, tdClass, colDividerClass } from "@/lib/ui";
import { formatAmount } from "@/lib/constants";
import { PURCHASE_TYPE_LABEL, PURCHASE_TYPE_SHORT, type PurchaseType, type SicOrder } from "@/lib/sicOrders";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { IconChevronDown } from "@/components/icons";
import ProviderPicker from "@/components/ui/ProviderPicker";

export type AwardProvider = { id: string; name: string; has_current_account: boolean };
type Draft = { key: string; purchaseType: PurchaseType; providerId: string; amount: string; fileIds: string[] };
export type AwardPayload = {
  purchase_type: PurchaseType;
  provider_id: string | null;
  amount: number | null;
  item_ids: string[];
  file_ids: string[];
}[];

type Ctx = {
  active: boolean;
  setActive: (v: boolean) => void;
  itemIds: string[];
  providers: AwardProvider[];
  // Alta de proveedores desde la OC (quien tiene el módulo Proveedores).
  canAddProviders: boolean;
  currentUserId: string;
  addProvider: (p: AwardProvider) => void;
  drafts: Draft[];
  multi: boolean;
  selected: string[];
  tried: boolean;
  keyOf: (itemId: string) => string;
  itemsOf: (key: string) => string[];
  draftLabel: (d: Draft, i: number) => string;
  toggle: (itemId: string, on: boolean) => void;
  toggleAll: (on: boolean) => void;
  assign: (itemIds: string[], key: string) => void;
  update: (key: string, patch: Partial<Draft>) => void;
  updateFiles: (key: string, fn: (prev: string[]) => string[]) => void;
  // Cotizaciones del borrador que todavía no están en ninguna OC (se subieron en esta adjudicación).
  unlinkedFileIds: (keys?: string[]) => string[];
  // Saca archivos de todos los borradores (se borraron).
  dropFiles: (ids: string[]) => void;
  add: () => string;
  remove: (key: string) => void;
  setTried: (v: boolean) => void;
};

const AwardContext = createContext<Ctx | null>(null);

export function useAward() {
  return useContext(AwardContext);
}

const emptyDraft = (key: string): Draft => ({ key, purchaseType: "normal", providerId: "", amount: "", fileIds: [] });

/** Envuelve la tabla de artículos y el panel de acciones. Sin `enabled` no hace nada. */
export function AwardProvider({
  enabled,
  startActive,
  items,
  orders,
  quoteFiles,
  providers: initialProviders,
  canAddProviders = false,
  currentUserId,
  children,
}: {
  enabled: boolean;
  // En cotización el editor arranca abierto; en "enviada" se abre con "Adjudicar ahora".
  startActive: boolean;
  items: { id: string; orderId: string | null }[];
  orders: SicOrder[];
  // Cotizaciones de la SIC: las que ya están en una OC pendiente vuelven a su borrador.
  quoteFiles: { id: string; orderId: string | null }[];
  providers: AwardProvider[];
  canAddProviders?: boolean;
  currentUserId: string;
  children: React.ReactNode;
}) {
  // Los proveedores dados de alta desde una OC se suman acá (sin refrescar la página, que pisaría el borrador).
  const [added, setAdded] = useState<AwardProvider[]>([]);
  const providers = useMemo(
    () =>
      [...initialProviders, ...added.filter((p) => !initialProviders.some((x) => x.id === p.id))].sort((x, y) =>
        x.name.localeCompare(y.name)
      ),
    [initialProviders, added]
  );
  // Si la validación técnica la devolvió, se retoma lo que Compras ya había cargado.
  const pending = orders.filter((o) => o.status === "pendiente").sort((a, b) => a.position - b.position);
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    pending.length > 0
      ? pending.map((o) => ({
          key: o.id,
          purchaseType: o.purchaseType,
          providerId: o.providerId ?? "",
          amount: o.amount !== null ? String(o.amount) : "",
          fileIds: quoteFiles.filter((f) => f.orderId === o.id).map((f) => f.id),
        }))
      : [emptyDraft("oc-1")]
  );
  const [assigned, setAssigned] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.filter((it) => it.orderId).map((it) => [it.id, it.orderId as string]))
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [active, setActive] = useState(startActive);
  const nextKey = useRef(drafts.length + 1);
  const itemIds = useMemo(() => items.map((it) => it.id), [items]);

  // Un artículo sin asignar (o de una OC quitada) queda en la primera.
  const keyOf = (itemId: string) => (drafts.some((d) => d.key === assigned[itemId]) ? assigned[itemId] : drafts[0].key);
  const value: Ctx = {
    active: enabled && active,
    setActive,
    itemIds,
    providers,
    canAddProviders,
    currentUserId,
    addProvider: (p) => setAdded((prev) => [...prev, p]),
    drafts,
    multi: drafts.length > 1,
    selected,
    tried,
    keyOf,
    itemsOf: (key) => itemIds.filter((id) => keyOf(id) === key),
    draftLabel: (d, i) => {
      const name = providers.find((p) => p.id === d.providerId)?.name;
      return `OC ${i + 1} · ${name ?? PURCHASE_TYPE_SHORT[d.purchaseType]}`;
    },
    toggle: (id, on) => setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id))),
    toggleAll: (on) => setSelected(on ? itemIds : []),
    assign: (ids, key) => {
      setAssigned((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, key])) }));
      setSelected([]);
    },
    // Funcional: la subida de una cotización termina después y no debe pisar lo que se editó mientras tanto.
    update: (key, patch) => setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d))),
    updateFiles: (key, fn) => setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, fileIds: fn(d.fileIds) } : d))),
    dropFiles: (ids) =>
      setDrafts((prev) => prev.map((d) => ({ ...d, fileIds: d.fileIds.filter((id) => !ids.includes(id)) }))),
    unlinkedFileIds: (keys) =>
      drafts
        .filter((d) => !keys || keys.includes(d.key))
        .flatMap((d) => d.fileIds)
        .filter((id) => !quoteFiles.some((f) => f.id === id && f.orderId)),
    add: () => {
      nextKey.current += 1;
      const key = `oc-${nextKey.current}`;
      setDrafts((prev) => [...prev, emptyDraft(key)]);
      return key;
    },
    remove: (key) => {
      setDrafts((prev) => prev.filter((d) => d.key !== key));
      setSelected([]);
    },
    setTried,
  };
  if (!enabled) return <>{children}</>;
  return <AwardContext.Provider value={value}>{children}</AwardContext.Provider>;
}

// ───────────── Tabla de artículos ─────────────
// Con una sola OC todos los artículos van a ella: no hay casillas ni columna.

/** Cabecera de la columna de casillas (marca o desmarca todos). */
export function AwardSelectAllTh() {
  const a = useAward();
  if (!a?.active || !a.multi) return null;
  const all = a.selected.length === a.itemIds.length && a.itemIds.length > 0;
  return (
    <th scope="col" className={cn(thClass, "w-10")}>
      <input
        type="checkbox"
        checked={all}
        onChange={(e) => a.toggleAll(e.target.checked)}
        aria-label="Marcar todos los artículos"
        className="h-4 w-4 rounded border-slate-300 accent-primary"
      />
    </th>
  );
}

export function AwardOrderTh() {
  const a = useAward();
  if (!a?.active || !a.multi) return null;
  return (
    <th scope="col" className={cn(thClass, colDividerClass, "w-44")}>
      OC
    </th>
  );
}

/** Casilla de un artículo. Los rechazados no se adjudican: celda vacía. */
export function AwardSelectTd({ itemId, rejected }: { itemId: string; rejected?: boolean }) {
  const a = useAward();
  if (!a?.active || !a.multi) return null;
  return (
    <td className={cn(tdClass, "align-top")}>
      {!rejected && (
        <input
          type="checkbox"
          checked={a.selected.includes(itemId)}
          onChange={(e) => a.toggle(itemId, e.target.checked)}
          aria-label="Marcar artículo"
          className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-primary"
        />
      )}
    </td>
  );
}

/** OC a la que va el artículo (solo lectura; se cambia marcando filas y usando la barra). */
export function AwardOrderTd({ itemId, rejected }: { itemId: string; label?: string; rejected?: boolean }) {
  const a = useAward();
  if (!a?.active || !a.multi) return null;
  const i = a.drafts.findIndex((d) => d.key === a.keyOf(itemId));
  return (
    <td className={cn(tdClass, colDividerClass, "align-top text-xs text-slate-600 [overflow-wrap:anywhere]")}>
      {!rejected && i >= 0 && a.draftLabel(a.drafts[i], i)}
    </td>
  );
}

/** Barra sobre la tabla con los artículos marcados: asignarlos a una OC de una vez. */
export function AwardBulkBar() {
  const a = useAward();
  if (!a?.active || !a.multi) return null;
  if (a.selected.length === 0) {
    return (
      <p className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
        Marcá artículos para pasarlos a otra OC.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-primary-soft px-4 py-2">
      <span className={`${numClass} text-xs font-medium text-primary`}>
        {a.selected.length} {a.selected.length === 1 ? "marcado" : "marcados"}
      </span>
      <span className="flex items-center gap-2">
        <select
          value=""
          onChange={(e) => e.target.value && a.assign(a.selected, e.target.value)}
          aria-label="Asignar los artículos marcados a una OC"
          className={cn(inputCompactClass, "min-h-11 bg-surface text-xs sm:min-h-7")}
        >
          <option value="">Asignar a OC…</option>
          {a.drafts.map((d, i) => (
            <option key={d.key} value={d.key}>
              {a.draftLabel(d, i)}
            </option>
          ))}
        </select>
        <Button variant="ghost" size="sm" onClick={() => a.toggleAll(false)}>
          Desmarcar
        </Button>
      </span>
    </div>
  );
}

// ───────────── Panel lateral ─────────────

const TYPES: PurchaseType[] = ["normal", "cuenta_corriente", "directa"];

/** Camino de aprobación que va a tomar la SIC: mismas reglas que award_sic en la base. */
function routeOf(drafts: Draft[], total: number, currency: "ARS" | "USD", threshold: number | null) {
  const over = currency === "USD" || (threshold !== null && total > threshold);
  if (drafts.some((d) => d.purchaseType === "normal")) return over ? "Validación técnica y Gerencia" : "Validación técnica";
  if (drafts.some((d) => d.purchaseType === "directa")) return over ? "Pasa a Gerencia" : "Aprobación directa";
  return "Aprobación directa";
}

type DraftErrors = { provider?: string; amount?: string; items?: string };

function errorsOf(a: Ctx, d: Draft): DraftErrors {
  const provider = a.providers.find((p) => p.id === d.providerId);
  const repeated = d.providerId !== "" && a.drafts.filter((x) => x.providerId === d.providerId).length > 1;
  return {
    provider:
      !d.providerId && d.purchaseType !== "directa"
        ? "Falta el proveedor"
        : repeated
          ? "Proveedor repetido"
          : d.purchaseType === "cuenta_corriente" && provider && !provider.has_current_account
            ? "Sin cuenta corriente"
            : undefined,
    amount: d.purchaseType !== "cuenta_corriente" && !(Number(d.amount) > 0) ? "Falta el monto" : undefined,
    items: a.itemsOf(d.key).length === 0 ? "Sin artículos" : undefined,
  };
}

export function AwardPanel({
  currency,
  gerenciaThreshold,
  noteField,
  hasNote,
  quoteField,
  onDiscardQuotes,
  loading,
  onCancel,
  onSubmit,
}: {
  currency: "ARS" | "USD";
  gerenciaThreshold: number | null;
  noteField: React.ReactNode;
  // Con un comentario escrito, el campo queda abierto.
  hasNote: boolean;
  // Archivos de cotización de una OC (los sube y borra SicActions).
  quoteField: (fileIds: string[], onChange: (fn: (prev: string[]) => string[]) => void) => React.ReactNode;
  // Borra cotizaciones que quedaron sin OC (OC quitada o adjudicación cancelada).
  onDiscardQuotes: (fileIds: string[]) => void;
  loading: boolean;
  onCancel?: () => void;
  onSubmit: (payload: AwardPayload) => void;
}) {
  const a = useAward();
  const [openKey, setOpenKey] = useState<string | null>(null);
  // La ventanita conserva su contenido mientras se cierra (ver Modal).
  const lastKey = useRef<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  if (!a?.active) return null;
  const { drafts, tried } = a;
  if (openKey) lastKey.current = openKey;

  const valid = a.itemIds.length > 0 && drafts.every((d) => Object.values(errorsOf(a, d)).every((e) => !e));
  const total = drafts.reduce(
    (acc, d) => acc + (d.purchaseType !== "cuenta_corriente" && Number(d.amount) > 0 ? Number(d.amount) : 0),
    0
  );
  const hasAmounts = drafts.some((d) => d.purchaseType !== "cuenta_corriente");
  const route = routeOf(drafts, total, currency, gerenciaThreshold);

  function submit() {
    a!.setTried(true);
    if (!valid) return;
    onSubmit(
      drafts.map((d) => ({
        purchase_type: d.purchaseType,
        provider_id: d.providerId || null,
        amount: d.purchaseType === "cuenta_corriente" ? null : Number(d.amount),
        item_ids: a!.itemsOf(d.key),
        file_ids: d.fileIds,
      }))
    );
  }

  const shownKey = openKey ?? lastKey.current;
  const shownIndex = drafts.findIndex((d) => d.key === shownKey);

  return (
    <div>
      {/* Lista con divisores (sin una caja por OC): cada fila abre su ventanita. */}
      <ul className="divide-y divide-slate-200 border-y border-slate-200">
        {drafts.map((d, i) => {
          const e = errorsOf(a, d);
          const firstError = e.provider ?? e.amount ?? e.items;
          const count = a.itemsOf(d.key).length;
          const name = a.providers.find((p) => p.id === d.providerId)?.name;
          const amount = d.purchaseType !== "cuenta_corriente" && Number(d.amount) > 0 ? formatAmount(Number(d.amount), currency) : null;
          return (
            <li key={d.key}>
              <button
                type="button"
                onClick={() => setOpenKey(d.key)}
                className={cn(
                  "press flex w-full items-center gap-3 border-l-2 px-2 py-2.5 text-left transition-colors duration-fast ease-out-expo hover:bg-slate-50",
                  tried && firstError ? "border-red-500" : "border-transparent"
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2 text-sm">
                    <span className="shrink-0 font-medium text-slate-900">OC {i + 1}</span>
                    <span className={cn("truncate", name ? "text-slate-800" : "text-slate-400")}>
                      {name ?? (d.purchaseType === "directa" ? "Sin proveedor" : "Seleccionar proveedor")}
                    </span>
                  </span>
                  <span className={`${numClass} mt-0.5 block text-xs text-slate-500`}>
                    {PURCHASE_TYPE_SHORT[d.purchaseType]} · {count} {count === 1 ? "artículo" : "artículos"}
                    {amount && ` · ${amount}`}
                    {d.fileIds.length > 0 && " · con cotización"}
                  </span>
                  {tried && firstError && <span className="mt-0.5 block text-xs text-red-600">{firstError}</span>}
                </span>
                <IconChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-slate-400" />
              </button>
            </li>
          );
        })}
      </ul>
      <Button variant="link" size="sm" className="mt-2" onClick={() => setOpenKey(a.add())}>
        + Agregar OC
      </Button>

      {/* Resumen: lo que suma la adjudicación y por dónde sigue. Cuenta corriente no suma (no tiene monto todavía). */}
      <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-[13px]">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-500">Total</dt>
          <dd className={`${numClass} text-base font-medium text-slate-900`}>
            {hasAmounts ? formatAmount(total, currency) : "A cargar con la factura"}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-500">Aprobación</dt>
          <dd className="text-right text-slate-800">{route}</dd>
        </div>
      </dl>
      {noteOpen || hasNote ? (
        noteField
      ) : (
        <Button variant="link" size="sm" className="mt-2" onClick={() => setNoteOpen(true)}>
          + Comentario
        </Button>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={submit} loading={loading}>
          Confirmar adjudicación
        </Button>
        {onCancel && (
          <Button
            variant="ghost"
            onClick={() => {
              const orphans = a.unlinkedFileIds();
              if (orphans.length > 0) {
                a.dropFiles(orphans);
                onDiscardQuotes(orphans);
              }
              onCancel();
            }}
            disabled={loading}
          >
            Cancelar
          </Button>
        )}
      </div>

      <Modal
        open={openKey !== null && shownIndex >= 0}
        onClose={() => setOpenKey(null)}
        title={shownIndex >= 0 ? `OC ${shownIndex + 1}` : "OC"}
        className="sm:max-w-md"
      >
        {shownIndex >= 0 && (
          <AwardOrderDialog
            draft={drafts[shownIndex]}
            index={shownIndex}
            currency={currency}
            quoteField={quoteField}
            onRemove={() => {
              // Sus cotizaciones se borran: sin la OC no respaldan nada (al confirmar quedarían sueltas).
              const { key, fileIds } = drafts[shownIndex];
              setOpenKey(null);
              setTimeout(() => a.remove(key), 200);
              if (fileIds.length > 0) onDiscardQuotes(fileIds);
            }}
            onClose={() => setOpenKey(null)}
          />
        )}
      </Modal>
    </div>
  );
}

/** Datos de una OC: modalidad, proveedor, monto y cotización. Los cambios van directo al borrador. */
function AwardOrderDialog({
  draft: d,
  index,
  currency,
  quoteField,
  onRemove,
  onClose,
}: {
  draft: Draft;
  index: number;
  currency: "ARS" | "USD";
  quoteField: (fileIds: string[], onChange: (fn: (prev: string[]) => string[]) => void) => React.ReactNode;
  onRemove: () => void;
  onClose: () => void;
}) {
  const a = useAward()!;
  const [confirmRemove, setConfirmRemove] = useState(false);
  const e = errorsOf(a, d);
  const count = a.itemsOf(d.key).length;
  const options = d.purchaseType === "cuenta_corriente" ? a.providers.filter((p) => p.has_current_account) : a.providers;
  const providerError = (a.tried || e.provider === "Proveedor repetido" || e.provider === "Sin cuenta corriente") && e.provider;
  const label = `de la OC ${index + 1}`;

  return (
    <div className="space-y-4">
      <div>
        <p id={`mod-${d.key}`} className={eyebrowClass}>
          Modalidad
        </p>
        <div role="radiogroup" aria-labelledby={`mod-${d.key}`} className="mt-1 grid grid-cols-3 gap-1">
          {TYPES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={d.purchaseType === t}
              onClick={() => a.update(d.key, { purchaseType: t })}
              className={cn(segmentClass(d.purchaseType === t), "justify-center px-1 text-xs")}
            >
              {PURCHASE_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className={eyebrowClass}>
          Proveedor{d.purchaseType === "directa" && " (opcional)"}
          {d.purchaseType === "cuenta_corriente" && " (con cuenta corriente)"}
        </span>
        <ProviderPicker
          providers={options}
          value={d.providerId}
          onChange={(id) => a.update(d.key, { providerId: id })}
          ariaLabel={`Proveedor ${label}`}
          invalid={!!providerError}
          canAdd={a.canAddProviders}
          currentUserId={a.currentUserId}
          newWithCurrentAccount={d.purchaseType === "cuenta_corriente"}
          existingNames={a.providers.map((p) => p.name)}
          onCreated={(p) => a.addProvider({ id: p.id, name: p.name, has_current_account: p.has_current_account })}
          rejectNew={(p) =>
            d.purchaseType === "cuenta_corriente" && !p.has_current_account
              ? "No tiene cuenta corriente: elegilo en una OC de cotización o compra directa."
              : null
          }
        />
        {providerError && <span className="mt-1 block text-xs text-red-600">{e.provider}</span>}
      </div>

      {d.purchaseType === "cuenta_corriente" ? (
        <p className="text-xs text-slate-500">El monto se carga cuando llega la factura.</p>
      ) : (
        <label className="block">
          <span className={eyebrowClass}>Monto ({currency})</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={d.amount}
            onChange={(ev) => a.update(d.key, { amount: ev.target.value })}
            aria-label={`Monto ${label}, en ${currency}`}
            className={cn(inputClass, numClass, a.tried && e.amount && "border-red-400")}
          />
          {a.tried && e.amount && <span className="mt-1 block text-xs text-red-600">{e.amount}</span>}
        </label>
      )}

      {(d.purchaseType === "normal" || d.fileIds.length > 0) && quoteField(d.fileIds, (fn) => a.updateFiles(d.key, fn))}

      <p className={`${numClass} text-xs text-slate-500`}>
        {count} {count === 1 ? "artículo" : "artículos"}
        {a.multi && ". Para pasar artículos a otra OC, marcalos en la tabla."}
      </p>
      {a.tried && e.items && <p className="text-xs text-red-600">Esta OC no tiene artículos: marcalos en la tabla y asignalos.</p>}

      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
        {!a.multi ? (
          <span />
        ) : confirmRemove ? (
          // Con cotización, se confirma en el lugar: también se borra el archivo.
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
            Se borra también su cotización.
            <Button variant="link-danger" size="sm" onClick={onRemove}>
              Quitar
            </Button>
            <Button variant="link" size="sm" onClick={() => setConfirmRemove(false)}>
              No
            </Button>
          </span>
        ) : (
          <Button variant="link-danger" size="sm" onClick={() => (d.fileIds.length > 0 ? setConfirmRemove(true) : onRemove())}>
            Quitar OC
          </Button>
        )}
        <Button onClick={onClose}>Listo</Button>
      </div>
    </div>
  );
}
