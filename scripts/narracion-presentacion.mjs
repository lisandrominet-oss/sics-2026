// Genera la voz del modo video de /presentacion a partir de app/presentacion/_video/guion.json.
// Por escena: Edge-TTS (voz es-AR-TomasNeural) → mp3 + subtítulos por frase; después escribe
// app/presentacion/_data/narracion.ts con el audio en base64 (va dentro del código y no en public/,
// así solo se oye con la sesión iniciada, igual que las capturas), los subtítulos y el segundo en que entra cada marca {n}.
// Uso: node scripts/narracion-presentacion.mjs
// Necesita edge-tts (por defecto el de ~/videos-miconect/.venv) y ffprobe (ffmpeg de Homebrew). Se pueden cambiar con
// EDGE_TTS=… y FFPROBE=…. El texto del guion se manda al servicio de voz de Microsoft: no poner datos personales.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const guion = JSON.parse(fs.readFileSync(path.join(raiz, "app/presentacion/_video/guion.json"), "utf8"));
const salida = path.join(raiz, "app/presentacion/_data/narracion.ts");
const EDGE = process.env.EDGE_TTS || path.join(os.homedir(), "videos-miconect/.venv/bin/edge-tts");
const FFPROBE = process.env.FFPROBE || "/opt/homebrew/opt/ffmpeg-full/bin/ffprobe";
const VOZ = "es-AR-TomasNeural";
const RITMO = "+6%";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "narracion-"));

const MARCA = /\{(\d+)\}/g;
const limpiar = (t) => t.replace(MARCA, "").replace(/\s+/g, " ").trim();

function segundos(srt) {
  const [h, m, s] = srt.replace(",", ".").split(":");
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function leerSrt(texto) {
  return texto
    .trim()
    .split(/\n\s*\n/)
    .map((bloque) => {
      const lineas = bloque.split("\n");
      const tiempo = lineas.find((l) => l.includes("-->"));
      if (!tiempo) return null;
      const [de, a] = tiempo.split("-->").map((x) => segundos(x.trim()));
      const texto = lineas.slice(lineas.indexOf(tiempo) + 1).join(" ").trim();
      return { de: +de.toFixed(2), a: +a.toFixed(2), texto };
    })
    .filter(Boolean);
}

// Una frase larga no entra en dos renglones: se corta en la coma (o punto y coma, dos puntos) más cercana a la mitad
// y el tiempo se reparte por cantidad de letras.
const MAX = 80;
function partir(s) {
  if (s.texto.length <= MAX) return [s];
  const cortes = [...s.texto.matchAll(/[,;:] /g)].map((m) => m.index + 1);
  if (!cortes.length) return [s];
  const mitad = s.texto.length / 2;
  const c = cortes.reduce((a, b) => (Math.abs(b - mitad) < Math.abs(a - mitad) ? b : a));
  const t = +(s.de + (c / s.texto.length) * (s.a - s.de)).toFixed(2);
  return [
    ...partir({ de: s.de, a: t, texto: s.texto.slice(0, c).trim() }),
    ...partir({ de: t, a: s.a, texto: s.texto.slice(c).trim() }),
  ];
}

// Segundo en que entra cada marca: se ubica su posición en el texto limpio, se busca la frase de los subtítulos
// que la contiene y se interpola dentro de esa frase por cantidad de letras.
function tiemposDeMarcas(voz, subs) {
  const limpio = limpiar(voz);
  const marcas = [];
  for (const m of voz.matchAll(MARCA)) {
    const antes = voz.slice(0, m.index).replace(MARCA, "");
    const pos = antes.replace(/\s+/g, " ").trimStart().length;
    marcas[Number(m[1]) - 1] = pos;
  }
  // Ubicación de cada subtítulo dentro del texto limpio.
  let cursor = 0;
  const tramos = subs.map((s) => {
    const ini = limpio.indexOf(s.texto.slice(0, 12), cursor);
    const desde = ini >= 0 ? ini : cursor;
    cursor = desde + s.texto.length;
    return { desde, hasta: cursor, de: s.de, a: s.a };
  });
  return marcas.map((pos) => {
    const t = tramos.find((x) => pos < x.hasta) ?? tramos[tramos.length - 1];
    const f = Math.min(1, Math.max(0, (pos - t.desde) / Math.max(1, t.hasta - t.desde)));
    return +(t.de + f * (t.a - t.de)).toFixed(2);
  });
}

let ts =
  "// Generado por scripts/narracion-presentacion.mjs a partir de app/presentacion/_video/guion.json. No editar a mano.\n" +
  `// Voz ${VOZ} (Edge-TTS), ritmo ${RITMO}.\n` +
  "export type Narracion = { audio: string; dur: number; marcas: number[]; subs: { de: number; a: number; texto: string }[] };\n" +
  "export const NARRACION: Record<string, Narracion> = {\n";

for (const e of guion.escenas) {
  const txt = path.join(tmp, `${e.id}.txt`);
  const mp3 = path.join(tmp, `${e.id}.mp3`);
  const srt = path.join(tmp, `${e.id}.srt`);
  fs.writeFileSync(txt, limpiar(e.voz));
  execFileSync(EDGE, ["--voice", VOZ, `--rate=${RITMO}`, "-f", txt, "--write-media", mp3, "--write-subtitles", srt], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  const frases = leerSrt(fs.readFileSync(srt, "utf8"));
  const subs = frases.flatMap(partir);
  const dur = +Number(
    execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3]).toString().trim()
  ).toFixed(2);
  const marcas = tiemposDeMarcas(e.voz, subs);
  const audio = "data:audio/mpeg;base64," + fs.readFileSync(mp3).toString("base64");
  ts += `  ${JSON.stringify(e.id)}: ${JSON.stringify({ dur, marcas, subs })
    .replace(/^\{/, `{ "audio": ${JSON.stringify(audio)}, `)},\n`;
  console.log(`${e.id.padEnd(14)} ${dur.toFixed(1).padStart(5)} s  ${subs.length} frases  marcas: ${marcas.join(", ")}`);
}
ts += "};\n";
fs.writeFileSync(salida, ts);
fs.rmSync(tmp, { recursive: true, force: true });
console.log("Escrito", path.relative(raiz, salida), (ts.length / 1024).toFixed(0) + " KB");
