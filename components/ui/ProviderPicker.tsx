"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { IconSearch, IconX } from "@/components/icons";
import { inputClass } from "@/lib/ui";
import { cn } from "@/lib/cn";
import { normalizeText } from "@/lib/normalize";
import { notify } from "@/lib/notify";
import Modal from "@/components/ui/Modal";
import ProviderForm from "@/components/ProviderForm";
import type { Database } from "@/lib/database.types";

type ProviderRow = Database["public"]["Tables"]["providers"]["Row"];
export type PickerProvider = { id: string; name: string };

/**
 * Selector de proveedor con buscador (misma mecánica que EmployeePicker).
 * Sin elegir: campo de búsqueda; la lista se abre debajo (en el flujo) al tocar, al escribir o con ↓, con ~5 filas y scroll.
 * Elegido: queda el nombre con una ✕ para cambiarlo.
 * Con `canAdd`, la última fila es "+ Agregar proveedor": abre otra ventanita con el alta completa y, al guardar,
 * el proveedor nuevo queda elegido (`onCreated` lo suma a la lista de quien lo usa).
 */
export default function ProviderPicker({
  providers,
  value,
  onChange,
  ariaLabel,
  invalid = false,
  placeholder = "Buscar proveedor",
  canAdd = false,
  currentUserId,
  newWithCurrentAccount = false,
  existingNames,
  onCreated,
  rejectNew,
}: {
  // Opciones (ya filtradas por quien lo usa: con cuenta corriente, sin los tomados por otra OC, etc.).
  providers: PickerProvider[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  invalid?: boolean;
  placeholder?: string;
  canAdd?: boolean;
  currentUserId?: string;
  // El alta arranca con "Tiene cuenta corriente" marcado (OC de cuenta corriente).
  newWithCurrentAccount?: boolean;
  // Todos los nombres, para avisar en el alta si ya existe (por defecto, los de `providers`).
  existingNames?: string[];
  onCreated?: (provider: ProviderRow) => void;
  // Si el proveedor recién creado no sirve acá (p. ej. una OC de cuenta corriente y se destildó), se agrega a la lista
  // pero no queda elegido; el texto explica por qué.
  rejectNew?: (provider: ProviderRow) => string | null;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout>>();
  const scrollTo = useRef<number | null>(null);
  // Mientras se navega con el teclado se ignora el hover (el scroll simula movimientos del mouse).
  const keyboardNav = useRef(false);
  const lastMouse = useRef<{ x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [adding, setAdding] = useState(false);
  // Texto con el que se abrió el alta (se conserva mientras la ventanita se cierra).
  const [addName, setAddName] = useState("");
  const [focusTarget, setFocusTarget] = useState<null | "input" | "clear">(
    null,
  );

  const indexed = useMemo(
    () => providers.map((p) => ({ provider: p, key: normalizeText(p.name) })),
    [providers],
  );
  const chosen = value ? providers.find((p) => p.id === value) : undefined;

  const q = normalizeText(query);
  const suggestions = useMemo(() => {
    const words = q ? q.split(" ") : [];
    const found = indexed.filter((c) => words.every((w) => c.key.includes(w)));
    if (!q) return found.map((c) => c.provider);
    // Los que empiezan con lo escrito van primero; el resto conserva el orden alfabético.
    const starts = found.filter((c) => c.key.startsWith(q));
    const rest = found.filter((c) => !c.key.startsWith(q));
    return [...starts, ...rest].map((c) => c.provider);
  }, [indexed, q]);
  // La fila de "Agregar" va al final y también se elige con el teclado.
  const addable = canAdd && !!currentUserId;
  const addIndex = addable ? suggestions.length : -1;
  const rowCount = suggestions.length + (addable ? 1 : 0);
  const showList = open && !chosen;

  // Elegir desmonta el buscador (el foco pasa a la ✕); quitar lo vuelve a montar (el foco vuelve al campo).
  useEffect(() => {
    if (focusTarget === "input" && !chosen) inputRef.current?.focus();
    else if (focusTarget === "clear" && chosen) clearRef.current?.focus();
    else return;
    setFocusTarget(null);
  }, [focusTarget, chosen]);

  useEffect(() => {
    if (scrollTo.current === null) return;
    document
      .getElementById(`${listId}-${scrollTo.current}`)
      ?.scrollIntoView({ block: "nearest" });
    scrollTo.current = null;
  }, [highlight, listId]);

  function pick(p: PickerProvider) {
    onChange(p.id);
    setQuery("");
    setHighlight(-1);
    setOpen(false);
    setFocusTarget("clear");
  }

  function startAdd() {
    setAddName(query.trim());
    setOpen(false);
    setAdding(true);
  }

  function choose(i: number) {
    if (i === addIndex) startAdd();
    else if (suggestions[i]) pick(suggestions[i]);
  }

  function hover(i: number, e: React.MouseEvent) {
    const last = lastMouse.current;
    const moved = !last || last.x !== e.clientX || last.y !== e.clientY;
    lastMouse.current = { x: e.clientX, y: e.clientY };
    if (moved) keyboardNav.current = false;
    if (!keyboardNav.current && i !== highlight) setHighlight(i);
  }

  function move(next: number) {
    keyboardNav.current = true;
    if (next !== highlight) scrollTo.current = next;
    setHighlight(next);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      if (showList) {
        // Cierra solo la lista, no la ventanita en la que está el campo.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (!showList) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (rowCount === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move((highlight + 1) % rowCount);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(highlight <= 0 ? rowCount - 1 : highlight - 1);
    } else if (
      e.key === "Enter" &&
      highlight >= 0 &&
      !e.nativeEvent.isComposing
    ) {
      // Solo con una fila resaltada: sin resaltar, Enter sigue siendo el del formulario.
      e.preventDefault();
      choose(highlight);
    }
  }

  const optionClass = (i: number) =>
    cn(
      "flex cursor-pointer items-center gap-2 px-3 py-2 text-sm transition-colors duration-fast ease-out-expo",
      i === highlight && "bg-slate-100",
    );

  return (
    <div>
      {chosen ? (
        <div
          className={cn(
            "mt-1 flex min-h-11 animate-scale-in items-center gap-2 rounded-lg border bg-slate-50 py-1 pl-3 pr-1 text-sm text-slate-900 sm:min-h-9",
            invalid ? "border-red-400" : "border-slate-300",
          )}
        >
          <span className="min-w-0 flex-1 truncate">{chosen.name}</span>
          <button
            type="button"
            ref={clearRef}
            onClick={() => {
              onChange("");
              setFocusTarget("input");
            }}
            aria-label={`Quitar ${chosen.name} y elegir otro proveedor`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 sm:h-7 sm:w-7"
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div>
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 mt-0.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
                setHighlight(normalizeText(e.target.value) ? 0 : -1);
                if (listRef.current) listRef.current.scrollTop = 0;
              }}
              // No se abre por foco (la ventanita enfoca su primer campo al abrirse): al tocar, al escribir o con ↓.
              onClick={() => setOpen(true)}
              onFocus={() => clearTimeout(blurTimer.current)}
              onBlur={() => {
                blurTimer.current = setTimeout(() => setOpen(false), 120);
              }}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              aria-label={ariaLabel}
              aria-invalid={invalid || undefined}
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-expanded={showList}
              aria-controls={showList ? listId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={
                showList && highlight >= 0
                  ? `${listId}-${highlight}`
                  : undefined
              }
              className={cn(
                inputClass,
                "bg-surface pl-9",
                invalid && "border-red-400",
              )}
            />
          </div>
          {showList && (
            // Lista con scroll (12,5 rem: 5 filas y el asomo de la sexta) y, debajo y fuera del scroll, "Agregar".
            // Va en el flujo (empuja lo de abajo, no flota): dentro de una ventanita corta no queda cortada.
            <div
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              // Evita que tocar la lista o su barra de scroll le saque el foco al campo (y la cierre).
              onMouseDown={(e) => e.preventDefault()}
              className="mt-1 animate-slide-down overflow-hidden rounded-lg border border-slate-200 bg-surface"
            >
              <div
                ref={listRef}
                className="max-h-[12.5rem] overflow-y-auto overscroll-contain py-1"
              >
                {suggestions.map((p, i) => (
                  <div
                    key={p.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === highlight}
                    onClick={() => pick(p)}
                    onMouseMove={(e) => hover(i, e)}
                    className={cn(optionClass(i), "text-slate-700")}
                  >
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  </div>
                ))}
                {suggestions.length === 0 && (
                  <p className="px-3 py-2 text-sm text-slate-500">
                    {providers.length === 0
                      ? "No hay proveedores."
                      : "No hay coincidencias."}
                  </p>
                )}
              </div>
              {addable && (
                <div
                  id={`${listId}-${addIndex}`}
                  role="option"
                  aria-selected={highlight === addIndex}
                  onClick={startAdd}
                  onMouseMove={(e) => hover(addIndex, e)}
                  className={cn(
                    optionClass(addIndex),
                    "border-t border-slate-200 font-medium text-primary",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {query.trim()
                      ? `+ Agregar «${query.trim()}»`
                      : "+ Agregar proveedor"}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {addable && (
        <Modal
          open={adding}
          onClose={() => setAdding(false)}
          title="Nuevo proveedor"
          className="sm:max-w-2xl"
        >
          <ProviderForm
            bare
            currentUserId={currentUserId!}
            initialName={addName}
            initialCurrentAccount={newWithCurrentAccount}
            existingNames={existingNames ?? providers.map((p) => p.name)}
            onCancel={() => setAdding(false)}
            onCreated={(p) => {
              onCreated?.(p);
              setAdding(false);
              const reason = rejectNew?.(p);
              if (reason) {
                setFocusTarget("input");
                notify.warning("Proveedor agregado, pero no elegido", reason);
                return;
              }
              onChange(p.id);
              setQuery("");
              setFocusTarget("clear");
              notify.success("Proveedor agregado");
            }}
          />
        </Modal>
      )}
    </div>
  );
}
