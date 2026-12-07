"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { IconArrowLeft, IconArrowRight, IconX } from "@/components/icons";
import type { Narracion } from "../_data/narracion";
import { ESCENAS_VISTA } from "./Escenas";
import { duracionRespaldo, ESCENAS, marcasRespaldo, subsRespaldo } from "./guion";

const ANCHO = 1600;
const ALTO = 900;

type Datos = Record<string, Narracion>;

// La narración pesa ~1 MB: se baja aparte (import dinámico) y se precarga apenas se abre la página.
let cargando: Promise<Datos | null> | null = null;
export function precargarNarracion() {
  cargando ??= import("../_data/narracion").then((m) => m.NARRACION).catch(() => null);
  return cargando;
}

function datosEscena(i: number, narracion: Datos | null) {
  const e = ESCENAS[i];
  const n = narracion?.[e.id];
  if (n) return { dur: n.dur, marcas: n.marcas, subs: n.subs };
  const dur = duracionRespaldo(e.voz);
  return { dur, marcas: marcasRespaldo(e.voz, dur), subs: subsRespaldo(e.voz, dur) };
}

// Si el navegador no deja reproducir sin un clic (NotAllowedError), queda en pausa. Cambiar de escena rápido corta
// un play() en curso (AbortError): eso no es un bloqueo y la reproducción sigue.
const bloqueado = (e: unknown) => e instanceof DOMException && e.name === "NotAllowedError";

// Modo video de la presentación: escenas a pantalla completa que avanzan con la voz.
// Teclas: Espacio (pausa), ← → (escena), C (subtítulos), Esc (salir).
export default function ModoVideo({ onCerrar }: { onCerrar: () => void }) {
  const [narracion, setNarracion] = useState<Datos | null>(null);
  const [listo, setListo] = useState(false);
  const [idx, setIdx] = useState(0);
  const [t, setT] = useState(0);
  const [reproduciendo, setReproduciendo] = useState(true);
  const [terminado, setTerminado] = useState(false);
  const [subtitulos, setSubtitulos] = useState(true);
  const [controles, setControles] = useState(true);
  const [escala, setEscala] = useState(1);

  const raiz = useRef<HTMLDivElement>(null);
  // Un solo elemento de audio para toda la presentación (Safari no deja reproducir audios nuevos sin un clic);
  // `audio` apunta a él solo mientras la escena actual tiene voz.
  const reproductor = useRef<HTMLAudioElement | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const alTerminar = useRef<() => void>(() => {});
  const reloj = useRef({ t: 0, ultimo: 0 });
  const ocultar = useRef<ReturnType<typeof setTimeout>>();

  const escena = ESCENAS[idx];
  const { dur, marcas, subs } = datosEscena(idx, narracion);
  const Vista = ESCENAS_VISTA[escena.id];

  // Carga de la narración y pantalla completa (el clic en «Reproducir» habilita las dos cosas).
  useEffect(() => {
    precargarNarracion().then((d) => {
      setNarracion(d);
      setListo(true);
    });
    raiz.current?.requestFullscreen?.().catch(() => {});
    // El botón «Reproducir» queda enfocado detrás: sin esto, Espacio también lo «tocaría».
    (document.activeElement as HTMLElement | null)?.blur();
    const a = new Audio();
    a.addEventListener("ended", () => alTerminar.current());
    // Si una voz no carga, la escena sigue con el reloj propio en vez de quedar colgada.
    a.addEventListener("error", () => {
      if (audio.current === a) audio.current = null;
    });
    reproductor.current = a;
    const html = document.documentElement;
    html.classList.add("pres-video");
    return () => {
      html.classList.remove("pres-video");
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      a.pause();
      a.removeAttribute("src");
    };
  }, []);

  // Si se sale de pantalla completa con la tecla del sistema, se cierra el modo video.
  useEffect(() => {
    const salir = () => {
      if (!document.fullscreenElement) onCerrar();
    };
    document.addEventListener("fullscreenchange", salir);
    return () => document.removeEventListener("fullscreenchange", salir);
  }, [onCerrar]);

  // Escala del lienzo de 1600 × 900 a la ventana.
  useEffect(() => {
    const medir = () => setEscala(Math.min(window.innerWidth / ANCHO, window.innerHeight / ALTO));
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);

  const irA = useCallback(
    (i: number) => {
      const destino = Math.max(0, Math.min(ESCENAS.length - 1, i));
      reloj.current = { t: 0, ultimo: performance.now() };
      // Misma escena (← con la escena ya empezada): se rebobina el audio, porque el efecto del audio no se vuelve a correr.
      if (destino === idx && audio.current) audio.current.currentTime = 0;
      // Otra escena: se suelta el audio viejo ya, para que el reloj no lea su tiempo sobre la escena nueva.
      if (destino !== idx && audio.current) {
        audio.current.pause();
        audio.current = null;
      }
      setT(0);
      setTerminado(false);
      setIdx(destino);
    },
    [idx]
  );

  const siguiente = useCallback(() => {
    if (idx >= ESCENAS.length - 1) {
      setTerminado(true);
      setReproduciendo(false);
      return;
    }
    irA(idx + 1);
  }, [idx, irA]);

  alTerminar.current = siguiente;

  // Audio de la escena actual.
  useEffect(() => {
    const a = reproductor.current;
    if (!listo || !a) return;
    const n = narracion?.[ESCENAS[idx].id];
    a.pause();
    if (!n) {
      audio.current = null;
      return;
    }
    a.src = n.audio;
    audio.current = a;
    if (reproduciendo) a.play().catch((e) => bloqueado(e) && setReproduciendo(false));
    // Solo al cambiar de escena: play/pausa se maneja aparte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, listo, narracion]);

  // Play / pausa.
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (reproduciendo && a.paused && !a.ended) a.play().catch((e) => bloqueado(e) && setReproduciendo(false));
    if (!reproduciendo && !a.paused) a.pause();
  }, [reproduciendo]);

  // Reloj: con audio manda el audio; sin audio, el tiempo real.
  useEffect(() => {
    if (!listo || !reproduciendo) return;
    let id = 0;
    reloj.current.ultimo = performance.now();
    const tick = (ahora: number) => {
      const a = audio.current;
      if (a) {
        setT(a.currentTime);
      } else {
        reloj.current.t += (ahora - reloj.current.ultimo) / 1000;
        reloj.current.ultimo = ahora;
        setT(reloj.current.t);
        if (reloj.current.t >= dur) {
          siguiente();
          return;
        }
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [listo, reproduciendo, dur, siguiente]);

  const alternar = useCallback(() => {
    if (terminado) {
      irA(0);
      setReproduciendo(true);
      return;
    }
    setReproduciendo((r) => !r);
  }, [terminado, irA]);

  // Controles: se esconden solos mientras corre y vuelven al mover el mouse.
  const mostrarControles = useCallback(() => {
    setControles(true);
    clearTimeout(ocultar.current);
    ocultar.current = setTimeout(() => setControles(false), 2500);
  }, []);
  useEffect(() => {
    mostrarControles();
    return () => clearTimeout(ocultar.current);
  }, [mostrarControles]);

  // Teclado.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "k") {
        e.preventDefault();
        // Un botón de los controles enfocado haría su propio clic al soltar Espacio (Firefox): se lo desenfoca.
        (document.activeElement as HTMLElement | null)?.blur();
        alternar();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        irA(idx + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        irA(t > 2 ? idx : idx - 1);
      }
      else if (e.key === "c" || e.key === "C") setSubtitulos((s) => !s);
      else if (e.key === "Escape") onCerrar();
      else return;
      mostrarControles();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [alternar, irA, idx, t, onCerrar, mostrarControles]);

  const sub = subs.find((s) => t >= s.de && t < s.a);
  const visibles = controles || !reproduciendo;

  return (
    <div
      ref={raiz}
      role="dialog"
      aria-modal="true"
      aria-label="Presentación de SICS en modo video"
      onMouseMove={mostrarControles}
      className={cn("fixed inset-0 z-50 flex items-center justify-center bg-inverse", !visibles && "cursor-none")}
    >
      <div style={{ width: ANCHO * escala, height: ALTO * escala }} className="relative overflow-hidden">
        <div style={{ width: ANCHO, height: ALTO, transform: `scale(${escala})`, transformOrigin: "0 0" }} onClick={alternar}>
          {listo && <Vista key={escena.id} t={t} m={marcas} />}
        </div>

        {subtitulos && sub && (
          <p
            className="pointer-events-none absolute inset-x-0 mx-auto w-fit max-w-[80%] text-balance rounded-lg bg-inverse/85 px-[1.2em] py-[0.5em] text-center font-medium leading-snug text-on-inverse"
            style={{ bottom: (visibles ? 96 : 28) * escala, fontSize: Math.max(14, 30 * escala) }}
          >
            {sub.texto}
          </p>
        )}

        {terminado && (
          <div className="absolute right-6 top-6 flex gap-3">
            <button type="button" onClick={alternar} className="press rounded-lg bg-primary px-6 py-3 text-[16px] font-semibold text-on-primary">
              Volver a ver
            </button>
            <button type="button" onClick={onCerrar} className="press rounded-lg bg-surface px-6 py-3 text-[16px] font-semibold text-slate-900 shadow-pop ring-1 ring-slate-200">
              Salir
            </button>
          </div>
        )}
      </div>

      {/* Controles */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 bg-inverse/90 px-4 pb-3 pt-2 text-on-inverse transition-opacity duration-base",
          visibles ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      >
        <div className="flex gap-1" aria-hidden="true">
          {ESCENAS.map((e, i) => {
            const relleno = i < idx || terminado ? 1 : i === idx ? Math.min(1, t / dur) : 0;
            return (
              <button
                key={e.id}
                type="button"
                tabIndex={-1}
                onClick={() => irA(i)}
                title={e.titulo}
                className="group flex h-4 flex-1 items-center"
              >
                <span className="h-1 w-full overflow-hidden rounded-full bg-on-inverse/20 transition-[height] group-hover:h-1.5">
                  <span className="block h-full origin-left bg-primary" style={{ transform: `scaleX(${relleno})` }} />
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-1 flex items-center gap-2 text-[14px]">
          <button type="button" onClick={() => irA(idx - 1)} aria-label="Escena anterior" className="press flex h-10 w-10 items-center justify-center rounded-lg hover:bg-on-inverse/10">
            <IconArrowLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={alternar}
            className="press h-10 min-w-[96px] rounded-lg bg-on-inverse/10 px-4 font-semibold hover:bg-on-inverse/20"
          >
            {terminado ? "Volver a ver" : reproduciendo ? "Pausa" : "Seguir"}
          </button>
          <button type="button" onClick={() => irA(idx + 1)} aria-label="Escena siguiente" className="press flex h-10 w-10 items-center justify-center rounded-lg hover:bg-on-inverse/10">
            <IconArrowRight className="h-5 w-5" />
          </button>
          <span className="ml-2 tabular-nums text-on-inverse/70">
            {idx + 1} / {ESCENAS.length} · {escena.titulo}
          </span>
          {!narracion && listo && <span className="text-on-inverse/70">· sin voz</span>}
          <span className="ml-auto" />
          <button
            type="button"
            onClick={() => setSubtitulos((s) => !s)}
            aria-pressed={subtitulos}
            className={cn("press h-10 rounded-lg px-3 font-semibold hover:bg-on-inverse/10", subtitulos ? "text-on-inverse" : "text-on-inverse/60")}
          >
            Subtítulos
          </button>
          <button type="button" onClick={onCerrar} aria-label="Salir del modo video" className="press flex h-10 w-10 items-center justify-center rounded-lg hover:bg-on-inverse/10">
            <IconX className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
