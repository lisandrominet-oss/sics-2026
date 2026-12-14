"use client";

// Adjudicación de la SIC (Compras): una OC por proveedor, cada una con su modalidad (cotización, cuenta corriente
// o compra directa), sus artículos y su monto. Los artículos se reparten en la tabla de Artículos (casillas y columna
// OC) y el panel lateral muestra las OC, el total, el camino de aprobación y un solo botón para confirmar.
// El borrador vive en este contexto, que envuelve la tabla (componente de servidor) y el panel (SicActions).

import { createContext, useContext, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { inputClass, inputCompactClass, numClass, segmentClass, thClass, tdClass, colDividerClass } from "@/lib/ui";
import { formatAmount } from "@/lib/constants";
import { PURCHASE_TYPE_SHORT, type PurchaseType, type SicOrder } from "@/lib/sicOrders";
import Button from "@/components/ui/Button";
import { IconX } from "@/components/icons";

export type AwardProvider = { id: string; name: string; has_current_account: boolean };
type Draft = { key: string; purchaseType: PurchaseType; providerId: string; amount: string };
export type AwardPayload = { purchase_type: PurchaseType; provider_id: string | null; amount: number | null; item_ids: string[] }[];

type Ctx = {
  active: boolean;
  setActive: (v: boolean) => void;
  itemIds: string[];
  providers: AwardProvider[];
  drafts: Draft[];
  selected: string[];
  tried: boolean;
  keyOf: (itemId: string) => string;
  itemsOf: (key: string) => string[];
  draftLabel: (d: Draft, i: number) => string;
  toggle: (itemId: string, on: boolean) => void;
  toggleAll: (on: boolean) => void;
  assign: (itemIds: string[], key: string) => void;
  update: (key: string, patch: Partial<Draft>) => void;
  add: () => void;
  remove: (key: string) => void;
  setTried: (v: boolean) => void;
};

const AwardContext = createContext<Ctx | null>(null);

export function useAward() {
  return useContext(AwardContext);
}

/** Envuelve la tabla de artículos y el panel de acciones. Sin `enabled` no hace nada. */
export function AwardProvider({
  enabled,
  startActive,
  items,
  orders,
  providers,
  children,
}: {
  enabled: boolean;
  // En cotización el editor arranca abierto; en "enviada" se abre con "Adjudicar ahora".
  startActive: boolean;
  items: { id: string; orderId: string | null }[];
  orders: SicOrder[];
  providers: AwardProvider[];
  children: React.ReactNode;
}) {
  // Si la validación técnica la devolvió, se retoma lo que Compras ya había cargado.
  const pending = orders.filter((o) => o.status === "pendiente").sort((a, b) => a.position - b.position);
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    pending.length > 0
      ? pending.map((o) => ({
          key: o.id,
          purchaseType: o.purchaseType,
          providerId: o.providerId ?? "",
          amount: o.amount !== null ? String(o.amount) : "",
        }))
      : [{ key: "oc-1", purchaseType: "normal", providerId: "", amount: "" }]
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
    drafts,
    selected,
    tried,
    keyOf,
    itemsOf: (key) => itemIds.filter((id) => keyOf(id) === key),
    draftLabel: (d, i) => {
      const name = providers.find((p) => p.id === d.providerId)?.name;
      return `${i + 1} · ${name ?? PURCHASE_TYPE_SHORT[d.purchaseType]}`;
    },
    toggle: (id, on) => setSelected(on ? [...selected, id] : selected.filter((x) => x !== id)),
    toggleAll: (on) => setSelected(on ? itemIds : []),
    assign: (ids, key) => {
      setAssigned({ ...assigned, ...Object.fromEntries(ids.map((id) => [id, key])) });
      setSelected([]);
    },
    update: (key, patch) => setDrafts(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d))),
    add: () => {
      nextKey.current += 1;
      setDrafts([...drafts, { key: `oc-${nextKey.current}`, purchaseType: "normal", providerId: "", amount: "" }]);
    },
    remove: (key) => setDrafts(drafts.filter((d) => d.key !== key)),
    setTried,
  };
  if (!enabled) return <>{children}</>;
  return <AwardContext.Provider value={value}>{children}</AwardContext.Provider>;
}

// ───────────── Tabla de artículos ─────────────

/** Cabecera de la columna de casillas (marca o desmarca todos). */
export function AwardSelectAllTh() {
  const a = useAward();
  if (!a?.active) return null;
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
  if (!a?.active) return null;
  return (
    <th scope="col" className={cn(thClass, colDividerClass, "w-48")}>
      OC
    </th>
  );
}

/** Casilla de un artículo. Los rechazados no se adjudican: celda vacía. */
export function AwardSelectTd({ itemId, rejected }: { itemId: string; rejected?: boolean }) {
  const a = useAward();
  if (!a?.active) return null;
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

/** OC a la que va el artículo (se cambia de a uno; para varios, la barra de marcados). */
export function AwardOrderTd({ itemId, label, rejected }: { itemId: string; label: string; rejected?: boolean }) {
  const a = useAward();
  if (!a?.active) return null;
  return (
    <td className={cn(tdClass, colDividerClass, "align-top")}>
      {!rejected && (
        <select
          value={a.keyOf(itemId)}
          onChange={(e) => a.assign([itemId], e.target.value)}
          aria-label={`OC de ${label}`}
          className={cn(inputCompactClass, "min-h-11 w-full bg-surface text-xs sm:min-h-7")}
        >
          {a.drafts.map((d, i) => (
            <option key={d.key} value={d.key}>
              {a.draftLabel(d, i)}
            </option>
          ))}
        </select>
      )}
    </td>
  );
}

/** Barra sobre la tabla con los artículos marcados: asignarlos a una OC de una vez. */
export function AwardBulkBar() {
  const a = useAward();
  if (!a?.active || a.selected.length === 0) return null;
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

export function AwardPanel({
  currency,
  gerenciaThreshold,
  noteField,
  loading,
  onCancel,
  onSubmit,
}: {
  currency: "ARS" | "USD";
  gerenciaThreshold: number | null;
  noteField: React.ReactNode;
  loading: boolean;
  onCancel?: () => void;
  onSubmit: (payload: AwardPayload) => void;
}) {
  const a = useAward();
  if (!a?.active) return null;
  const { drafts, providers, tried } = a;
  const multi = drafts.length > 1;

  const repeated = (d: Draft) => d.providerId !== "" && drafts.filter((x) => x.providerId === d.providerId).length > 1;
  const errorsOf = (d: Draft) => {
    const provider = providers.find((p) => p.id === d.providerId);
    return {
      provider:
        !d.providerId && d.purchaseType !== "directa"
          ? "Elegí el proveedor"
          : repeated(d)
            ? "Proveedor repetido"
            : d.purchaseType === "cuenta_corriente" && provider && !provider.has_current_account
              ? "Sin cuenta corriente"
              : undefined,
      amount: d.purchaseType !== "cuenta_corriente" && !(Number(d.amount) > 0) ? "Falta el monto" : undefined,
      items: a.itemsOf(d.key).length === 0 ? "Sin artículos: marcalos en la tabla y asignalos" : undefined,
    };
  };
  const valid = a.itemIds.length > 0 && drafts.every((d) => Object.values(errorsOf(d)).every((e) => !e));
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
      }))
    );
  }

  return (
    <div>
      <ol className="space-y-2">
        {drafts.map((d, i) => {
          const e = errorsOf(d);
          const count = a.itemsOf(d.key).length;
          const providerError = (tried || repeated(d)) && e.provider;
          const options = d.purchaseType === "cuenta_corriente" ? providers.filter((p) => p.has_current_account) : providers;
          return (
            <li key={d.key} className="rounded-lg border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">
                  OC {i + 1}
                  <span className={`${numClass} ml-2 text-xs font-normal text-slate-500`}>
                    {count} {count === 1 ? "artículo" : "artículos"}
                  </span>
                </span>
                {multi && (
                  <button
                    type="button"
                    onClick={() => a.remove(d.key)}
                    aria-label={`Quitar OC ${i + 1}`}
                    className="press -my-1 inline-flex h-11 w-11 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-900 sm:h-7 sm:w-7"
                  >
                    <IconX className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div role="radiogroup" aria-label={`Modalidad de la OC ${i + 1}`} className="mt-2 grid grid-cols-3 gap-1">
                {TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={d.purchaseType === t}
                    onClick={() => a.update(d.key, { purchaseType: t })}
                    className={cn(segmentClass(d.purchaseType === t), "justify-center px-1 text-xs")}
                  >
                    {PURCHASE_TYPE_SHORT[t]}
                  </button>
                ))}
              </div>
              <select
                value={d.providerId}
                onChange={(ev) => a.update(d.key, { providerId: ev.target.value })}
                aria-label={`Proveedor de la OC ${i + 1}`}
                className={cn(inputClass, "mt-2 bg-surface", providerError && "border-red-400")}
              >
                <option value="">{d.purchaseType === "directa" ? "Proveedor (opcional)" : "Proveedor…"}</option>
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {providerError && <p className="mt-1 text-xs text-red-600">{e.provider}</p>}
              {d.purchaseType !== "cuenta_corriente" && (
                <>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={d.amount}
                    onChange={(ev) => a.update(d.key, { amount: ev.target.value })}
                    placeholder={`Monto ${currency} *`}
                    aria-label={`Monto de la OC ${i + 1}, en ${currency}`}
                    className={cn(inputClass, numClass, tried && e.amount && "border-red-400")}
                  />
                  {tried && e.amount && <p className="mt-1 text-xs text-red-600">{e.amount}</p>}
                </>
              )}
              {(tried || multi) && e.items && <p className="mt-1.5 text-xs text-red-600">{e.items}</p>}
            </li>
          );
        })}
      </ol>
      <Button variant="link" size="sm" className="mt-2" onClick={a.add}>
        + Agregar OC
      </Button>

      {/* Resumen: lo que suma la adjudicación y por dónde sigue. Cuenta corriente no suma (no tiene monto todavía). */}
      <dl className="mt-4 space-y-1.5 rounded-lg bg-slate-50 px-3 py-2.5 text-[13px]">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-500">Total</dt>
          <dd className={`${numClass} text-base font-medium text-slate-900`}>
            {hasAmounts ? formatAmount(total, currency) : "Sin monto (cuenta corriente)"}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-slate-500">Aprobación</dt>
          <dd className="text-right text-slate-800">{route}</dd>
        </div>
      </dl>
      {noteField}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={submit} loading={loading}>
          Confirmar adjudicación
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={loading}>
            Cancelar
          </Button>
        )}
      </div>
    </div>
  );
}
