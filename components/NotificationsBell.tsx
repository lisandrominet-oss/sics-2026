"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { STATUS_LABELS } from "@/lib/constants";
import { Skeleton } from "@/components/ui/Skeleton";
import { IconBell, IconCheck } from "@/components/icons";
import { SIC_MESSAGES_READ_EVENT } from "@/lib/sicChat";
import type { Database } from "@/lib/database.types";

type Notification = {
  id: string;
  code: string;
  subject: string;
  status: Database["public"]["Enums"]["sic_status"];
  /** La SIC espera una acción tuya (get_pending_notifications). */
  pending: boolean;
  /** Hay consultas nuevas de otros en el chat de la SIC (get_message_notifications). */
  message: boolean;
  /** Para ordenar: lo más reciente arriba. */
  at: string;
};

// Une las dos listas en una fila por SIC.
function merge(
  pending: { id: string; code: string; subject: string; status: Notification["status"]; updated_at: string }[],
  messages: { id: string; code: string; subject: string; status: Notification["status"]; last_message_at: string }[]
): Notification[] {
  const byId = new Map<string, Notification>();
  for (const p of pending) byId.set(p.id, { ...p, pending: true, message: false, at: p.updated_at });
  for (const m of messages) {
    const prev = byId.get(m.id);
    if (prev) byId.set(m.id, { ...prev, message: true, at: Date.parse(prev.at) > Date.parse(m.last_message_at) ? prev.at : m.last_message_at });
    else byId.set(m.id, { id: m.id, code: m.code, subject: m.subject, status: m.status, pending: false, message: true, at: m.last_message_at });
  }
  return Array.from(byId.values()).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// `sidebar`: fila con texto (sin uso desde el rediseño B). `bar`: solo el ícono, en la barra superior (celular y escritorio).
export default function NotificationsBell({
  userId,
  variant = "sidebar",
}: {
  userId: string;
  variant?: "sidebar" | "bar";
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  // AppShell monta una campana en la barra y otra en el menú; la que queda oculta (display: none) no consulta.
  // Si cambia el ancho de pantalla y pasa a verse, carga entonces. El menú queda montado entre pantallas,
  // así que también se vuelve a consultar al cambiar de ruta (antes se remontaba y consultaba en cada navegación).
  // El menú ya no se remonta al navegar: el panel se cierra solo al cambiar de ruta.
  useEffect(() => setOpen(false), [pathname]);

  // El chat de la SIC avisa cuando marca leídos sus mensajes: la fila pierde "Consulta nueva" (y se va si no quedaba
  // otra cosa) y se vuelve a consultar. Cada carga lleva un número: si llega una respuesta de una carga anterior
  // (por ejemplo, la que salió al navegar a la SIC, antes de marcar leído), se descarta y no revive el aviso.
  useEffect(() => {
    let cancelled = false;
    let version = 0;
    function load() {
      if (!ref.current || ref.current.offsetParent === null) return;
      const v = ++version;
      const supabase = createClient();
      Promise.all([
        supabase.rpc("get_pending_notifications", { p_limit: 20 }),
        supabase.rpc("get_message_notifications", { p_limit: 20 }),
      ]).then(([pending, messages]) => {
        if (!cancelled && v === version) setItems(merge(pending.data ?? [], messages.data ?? []));
      });
    }
    function onRead(e: Event) {
      const sicId = (e as CustomEvent<string>).detail;
      setItems((prev) =>
        prev
          ? prev.flatMap((it) => (it.id !== sicId ? [it] : it.pending ? [{ ...it, message: false }] : []))
          : prev
      );
      load();
    }
    load();
    const mq = window.matchMedia("(min-width: 1024px)");
    mq.addEventListener("change", load);
    window.addEventListener(SIC_MESSAGES_READ_EVENT, onRead);
    return () => {
      cancelled = true;
      mq.removeEventListener("change", load);
      window.removeEventListener(SIC_MESSAGES_READ_EVENT, onRead);
    };
  }, [pathname]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  async function dismiss(item: Notification) {
    setItems((prev) => (prev ? prev.filter((it) => it.id !== item.id) : prev));
    const supabase = createClient();
    await Promise.all([
      item.pending
        ? supabase.from("notification_reads").upsert({ profile_id: userId, sic_id: item.id, read_at: new Date().toISOString() })
        : null,
      item.message ? supabase.rpc("mark_sic_messages_read", { p_sic_id: item.id }) : null,
    ]);
  }

  const count = items?.length ?? 0;

  const bar = variant === "bar";
  const panelId = `notifications-panel-${variant}`;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={panelId}
        aria-label={bar ? (count > 0 ? `Notificaciones: ${count} pendientes` : "Notificaciones") : undefined}
        className={
          bar
            ? "flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:h-9 lg:w-9"
            : "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-900"
        }
      >
        <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
          <IconBell />
          {/* Contador a 10 px a propósito: círculo de 16 px (el botón ya tiene aria-label). */}
          {count > 0 && (
            <span
              key={count}
              className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[1rem] animate-check-pop items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white"
            >
              {count > 9 ? "9+" : count}
            </span>
          )}
        </span>
        {!bar && "Notificaciones"}
      </button>

      {open && (
        <div
          id={panelId}
          className={`absolute top-full z-50 mt-2 animate-slide-down overflow-hidden rounded-lg border border-slate-200 bg-surface shadow-pop ${
            bar ? "right-0 w-[min(22rem,calc(100vw-1.5rem))]" : "left-0 w-full"
          }`}
        >
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notificaciones</p>
            <p className="text-xs text-slate-400">SICs que requieren tu atención</p>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {items === null && (
              <div role="status" aria-label="Cargando notificaciones" className="space-y-3 px-4 py-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="space-y-2">
                    <Skeleton className="h-3.5 w-1/3" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                ))}
                <span className="sr-only">Cargando…</span>
              </div>
            )}
            {items?.length === 0 && (
              <div className="flex flex-col items-center px-4 py-8 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <IconCheck />
                </span>
                <p className="mt-3 text-sm font-medium text-slate-700">Estás al día</p>
              </div>
            )}
            {items?.map((item) => (
              <Link
                key={item.id}
                href={`/sic/${item.id}`}
                prefetch={false}
                onClick={() => dismiss(item)}
                className="block border-b border-slate-50 px-4 py-3 transition-colors last:border-0 hover:bg-slate-50"
              >
                <p className="text-sm font-semibold text-slate-900">{item.code}</p>
                <p className="truncate text-xs text-slate-500">{item.subject}</p>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  {item.pending ? STATUS_LABELS[item.status] : null}
                  {item.pending && item.message ? " · " : null}
                  {item.message ? <span className="text-primary">Consulta nueva</span> : null}
                </p>
              </Link>
            ))}
          </div>
          <Link
            href="/dashboard?filter=mia"
            onClick={() => setOpen(false)}
            className="block bg-slate-50 px-4 py-2.5 text-center text-xs font-semibold text-slate-900 underline underline-offset-2 hover:bg-slate-100"
          >
            Ver todas
          </Link>
        </div>
      )}
    </div>
  );
}
