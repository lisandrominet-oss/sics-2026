"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/cn";
import { inputClass, numClass } from "@/lib/ui";
import { formatDate, formatShortDateTime } from "@/lib/constants";
import { SIC_MESSAGES_READ_EVENT } from "@/lib/sicChat";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Avatar from "@/components/ui/Avatar";
import EmptyState from "@/components/ui/EmptyState";

export type SicMensaje = {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: string;
};

const MAX = 2000;
// Cuántos mensajes se ven sin desplegar: los últimos (la página scrollea como documento, sin paneles con scroll propio).
const VISIBLES = 6;

/**
 * Consultas de la SIC: chat entre todos los que pueden abrirla (la base decide quién: misma regla que el recorrido).
 * Los mensajes no se editan ni se borran. Llegan en vivo por Supabase Realtime; con la SIC terminada queda solo lectura.
 */
export default function SicChat({
  sicId,
  currentUserId,
  initialMessages,
  lastReadAt,
  readOnly,
}: {
  sicId: string;
  currentUserId: string;
  initialMessages: SicMensaje[];
  /** Hasta cuándo había leído el usuario al abrir la SIC (null: nunca). Marca cuáles son nuevos. */
  lastReadAt: string | null;
  readOnly: boolean;
}) {
  const [mensajes, setMensajes] = useState(initialMessages);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [todos, setTodos] = useState(false);
  // El corte de "nuevos" se fija al abrir la SIC: lo de otros posterior (incluido lo que llega en vivo) lleva el punto.
  const [corte] = useState(() => (lastReadAt ? Date.parse(lastReadAt) : null));
  const esNuevoDeOtro = (m: SicMensaje) => m.author_id !== currentUserId && (corte === null || Date.parse(m.created_at) > corte);
  const supabase = useRef(createClient()).current;

  const marcarLeido = useCallback(async () => {
    await supabase.rpc("mark_sic_messages_read", { p_sic_id: sicId });
    window.dispatchEvent(new CustomEvent(SIC_MESSAGES_READ_EVENT, { detail: sicId }));
  }, [supabase, sicId]);

  // Puede haber varias recargas en vuelo (envío propio, mensajes en vivo): solo vale la respuesta de la última.
  const pedido = useRef(0);
  const recargar = useCallback(async () => {
    const n = ++pedido.current;
    const { data, error } = await supabase.rpc("get_sic_messages", { p_sic_id: sicId });
    if (!error && data && n === pedido.current) setMensajes(data);
  }, [supabase, sicId]);

  // Al abrir: marcar leído. En vivo: cada mensaje nuevo de esta SIC recarga la lista (trae el nombre del autor)
  // y, si es de otro, vuelve a marcar leído porque el usuario lo está viendo. Al quedar suscripto (también al
  // reconectar, por ejemplo después de que el celular se durmió) se recarga: así no se pierde lo que entró mientras tanto.
  useEffect(() => {
    marcarLeido();
    const canal = supabase
      .channel(`sic-messages-${sicId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "sic_messages", filter: `sic_id=eq.${sicId}` },
        (payload) => {
          recargar();
          if ((payload.new as { author_id?: string }).author_id !== currentUserId) marcarLeido();
        }
      )
      .subscribe((estado) => {
        if (estado === "SUBSCRIBED") recargar();
      });
    return () => {
      supabase.removeChannel(canal);
    };
  }, [supabase, sicId, currentUserId, marcarLeido, recargar]);

  // Candado con ref (no con el estado): un Enter repetido antes del próximo render no manda dos veces.
  const enviandoRef = useRef(false);
  async function enviar(e?: FormEvent) {
    e?.preventDefault();
    const body = texto.trim();
    if (!body || enviandoRef.current) return;
    enviandoRef.current = true;
    setEnviando(true);
    // Se vacía antes de enviar, así lo que se escriba mientras tanto no se pierde; si falla, vuelve el texto.
    setTexto("");
    const { error } = await supabase.rpc("post_sic_message", { p_sic_id: sicId, p_body: body });
    enviandoRef.current = false;
    setEnviando(false);
    if (error) {
      setTexto((actual) => (actual ? `${body}\n${actual}` : body));
      notify.error("No se pudo enviar la consulta", error.message);
      return;
    }
    recargar();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter envía; Shift+Enter hace un salto de línea. Mientras se compone un acento (IME) no se envía.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      enviar();
    }
  }

  const visibles = todos ? mensajes : mensajes.slice(-VISIBLES);
  const ocultos = mensajes.length - visibles.length;
  const nuevos = mensajes.filter(esNuevoDeOtro).length;
  const largo = texto.trim().length;

  return (
    <Card padding="none" className="text-sm">
      <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          Consultas
          {nuevos > 0 && (
            <span className={cn(numClass, "rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-5 text-on-primary")}>
              {nuevos} {nuevos === 1 ? "nueva" : "nuevas"}
            </span>
          )}
        </h2>
        {ocultos > 0 && (
          <button
            type="button"
            onClick={() => setTodos(true)}
            className="-my-2 py-2 text-xs text-slate-500 hover:text-slate-900 max-sm:-my-3 max-sm:py-3"
          >
            Ver {ocultos} anteriores
          </button>
        )}
      </div>

      {mensajes.length === 0 ? (
        <div className="px-5 pb-3">
          <EmptyState
            size="sm"
            title="Sin consultas todavía"
            description={readOnly ? undefined : "Preguntá acá lo que necesites sobre esta compra: queda registrado en la SIC."}
          />
        </div>
      ) : (
        <ol className="space-y-3 px-5 pb-3" aria-live="polite">
          {visibles.map((m) => {
            const propio = m.author_id === currentUserId;
            const esNuevo = esNuevoDeOtro(m);
            return (
              <li key={m.id} className="flex gap-3">
                <Avatar nombre={m.author_name} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="min-w-0 truncate text-xs font-medium text-slate-900">
                      {propio ? "Vos" : m.author_name}
                      {esNuevo && (
                        <span aria-hidden="true" className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" />
                      )}
                      {esNuevo && <span className="sr-only"> (nueva)</span>}
                    </p>
                    <time dateTime={m.created_at} title={formatDate(m.created_at)} className={cn(numClass, "shrink-0 text-xs text-slate-500")}>
                      {formatShortDateTime(m.created_at)}
                    </time>
                  </div>
                  <p
                    className={cn(
                      "mt-1 whitespace-pre-line px-3 py-2 text-[13px] text-slate-800 [overflow-wrap:anywhere]",
                      propio ? "bg-primary-soft" : "bg-slate-100"
                    )}
                  >
                    {m.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {readOnly ? (
        <p className="border-t border-slate-200 px-5 py-3 text-xs text-slate-500">La SIC terminó: la conversación queda como registro.</p>
      ) : (
        <form onSubmit={enviar} className="border-t border-slate-200 px-5 py-3">
          <label htmlFor={`consulta-${sicId}`} className="sr-only">
            Escribir una consulta
          </label>
          <textarea
            id={`consulta-${sicId}`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={onKeyDown}
            rows={2}
            maxLength={MAX}
            placeholder="Escribí una consulta…"
            className={cn(inputClass, "mt-0 resize-y")}
          />
          <div className="mt-2 flex items-start justify-between gap-3">
            <p className="text-xs text-slate-500">
              Lo leen todos los que ven esta SIC. No escribas montos.
              {largo > MAX - 200 && <span className={cn(numClass, "ml-1")}>{largo}/{MAX}</span>}
            </p>
            <Button type="submit" loading={enviando} disabled={largo === 0}>
              Enviar
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
