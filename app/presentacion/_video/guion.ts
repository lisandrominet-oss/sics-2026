import guion from "./guion.json";

export type Escena = { id: string; titulo: string; voz: string };

export const ESCENAS: Escena[] = guion.escenas;

const MARCA = /\{(\d+)\}/g;

/** Texto que se lee, sin las marcas {n}. */
export function limpiar(voz: string): string {
  return voz.replace(MARCA, "").replace(/\s+/g, " ").trim();
}

/** Duración estimada sin audio (≈ 14 letras por segundo, como la voz con ritmo +6 %). */
export function duracionRespaldo(voz: string): number {
  return Math.max(6, limpiar(voz).length / 14 + 1);
}

/** Sin audio, cada marca entra en proporción a su posición en el texto. */
export function marcasRespaldo(voz: string, dur: number): number[] {
  const total = limpiar(voz).length || 1;
  const marcas: number[] = [];
  for (const m of voz.matchAll(MARCA)) {
    const antes = voz.slice(0, m.index).replace(MARCA, "").replace(/\s+/g, " ").trimStart();
    marcas[Number(m[1]) - 1] = Math.max(0.1, (antes.length / total) * (dur - 1));
  }
  return marcas;
}

/** Subtítulos sin audio: una frase tras otra, repartidas por largo. */
export function subsRespaldo(voz: string, dur: number) {
  const frases = limpiar(voz).match(/[^.!?]+[.!?]*/g)?.map((f) => f.trim()).filter(Boolean) ?? [];
  const total = frases.reduce((s, f) => s + f.length, 0) || 1;
  let t = 0.1;
  return frases.map((texto) => {
    const d = (texto.length / total) * (dur - 1);
    const sub = { de: t, a: t + d, texto };
    t += d;
    return sub;
  });
}
