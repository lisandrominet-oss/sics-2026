"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { IconMore } from "@/components/icons";

// Menú "⋯" de acciones secundarias (patrón de SAP Fiori / Odoo): lo que no es la acción principal vive acá.
// Mismo cierre que InfoTip: Escape, clic afuera. Flechas para moverse entre ítems. Sin librerías.
export type MenuItem =
  | { type?: "item"; label: string; icon?: ReactNode; danger?: boolean; onSelect: () => void }
  | { type: "separator" };

export default function Menu({ items, label = "Más acciones" }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const focusables = () => Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    focusables()[0]?.focus();
    function onPointer(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = focusables();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === "ArrowDown" ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
        list[next]?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          // Sin borde en reposo: el fondo aparece solo al pasar el mouse o con el menú abierto.
          "press inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 transition-colors duration-fast sm:h-8 sm:w-8",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          open ? "bg-primary-soft text-primary" : "hover:bg-slate-100 hover:text-primary"
        )}
      >
        <IconMore className="h-5 w-5" />
      </button>
      {open && (
        <div
          ref={listRef}
          id={id}
          role="menu"
          aria-label={label}
          className="absolute right-0 top-full z-30 mt-1.5 w-56 animate-slide-down rounded-lg border border-slate-200 bg-surface p-1 shadow-pop"
        >
          {items.map((it, i) =>
            it.type === "separator" ? (
              <div key={i} role="separator" className="my-1 h-px bg-slate-100" />
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                className={cn(
                  "flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors duration-fast sm:min-h-8",
                  "focus-visible:outline-none",
                  it.danger
                    ? "text-red-700 hover:bg-red-50 focus-visible:bg-red-50"
                    : "text-slate-800 hover:bg-slate-100 focus-visible:bg-slate-100"
                )}
              >
                <span className={cn("shrink-0", it.danger ? "text-red-600" : "text-slate-500")}>{it.icon}</span>
                {it.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
