import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { IconCheck, IconEye, IconLayers, IconPackage, IconSettings, IconUsers } from "@/components/icons";
import StatusBadge from "@/components/StatusBadge";
import Celular from "../_components/Celular";
import Navegador from "../_components/Navegador";
import { Rol, type Carril } from "../_components/Rol";
import Detalle from "../_pantallas/Detalle";
import Tablero from "../_pantallas/Tablero";
import { detalle, nuevaSic, tablero } from "../_data/capturas";
import { RECORRIDO } from "../_data/sics-demo";

// Escenas del modo video. Lienzo fijo de 1600 × 900 px que ModoVideo escala a la pantalla.
// `t` es el segundo de la escena y `m` el segundo en que entra cada marca {n} del guion (m[0] = {1}).
// Todo lo que entra lo decide `t`, así pausar, adelantar o volver atrás deja la escena en el estado justo.
export type PropsEscena = { t: number; m: number[] };

const llego = (t: number, en: number | undefined) => en !== undefined && t >= en;

function Entra({
  t,
  en,
  children,
  className,
  como = "subir",
}: {
  t: number;
  en: number | undefined;
  children: ReactNode;
  className?: string;
  como?: "subir" | "aparecer" | "crecer";
}) {
  const v = llego(t, en);
  const oculto = { subir: "translate-y-6 opacity-0", aparecer: "opacity-0", crecer: "scale-95 opacity-0" }[como];
  return (
    <div
      className={cn(
        "transition-[opacity,transform] duration-slow ease-out-expo motion-reduce:transition-none",
        v ? "translate-y-0 scale-100 opacity-100" : oculto,
        className
      )}
    >
      {children}
    </div>
  );
}

function Encabezado({ etiqueta, titulo, t }: { etiqueta: string; titulo: string; t: number }) {
  return (
    <Entra t={t} en={0}>
      <p className="flex items-center gap-3 text-[24px] font-medium text-slate-500">
        <img src="/brand/isotipo-color.svg" alt="" className="h-8 w-auto" />
        {etiqueta}
      </p>
      <h2 className="mt-4 max-w-[1100px] text-balance text-[64px] font-semibold leading-[1.05] tracking-tight text-slate-900">{titulo}</h2>
    </Entra>
  );
}

function Lienzo({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("relative h-[900px] w-[1600px] overflow-hidden bg-surface px-[96px] pt-[72px]", className)}>{children}</div>;
}

// 1 · Apertura
function Apertura({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <div className="absolute -right-[160px] -top-[120px] h-[900px] w-[900px] rounded-full bg-canvas" aria-hidden="true" />
      <Entra t={t} en={0} como="aparecer">
        <img src="/brand/logo-completo-color.svg" alt="Servicios Industriales" className="h-[72px] w-auto" />
      </Entra>
      <Entra t={t} en={m[0]} className="mt-[96px]">
        <p className="text-[30px] font-medium text-slate-500">Presentación · Diciembre 2026</p>
        <h1 className="mt-2 text-[200px] font-semibold leading-[0.95] tracking-tight text-slate-900">SICS</h1>
        <p className="mt-6 max-w-[620px] text-balance text-[40px] font-medium leading-tight text-slate-700">
          El sistema de compras de Servicios Industriales.
        </p>
      </Entra>
      <Entra t={t} en={m[1]} className="mt-10">
        <p className="inline-flex items-center gap-3 rounded-full bg-primary-soft px-6 py-3 text-[26px] font-medium text-primary">
          Del pedido a la factura, en un solo lugar
        </p>
      </Entra>
      <Entra t={t} en={m[0]} className="absolute right-[150px] top-[110px]">
        <Celular zoom={1.25} alto="44rem">
          <Tablero />
        </Celular>
      </Entra>
    </Lienzo>
  );
}

// 2 · El problema
const DATOS = [
  { cifra: "60–70", texto: "pedidos de compra por mes" },
  { cifra: "≈ 7 días", texto: "esperando en Gerencia" },
  { cifra: "A mano", texto: "mensajes y llamados, uno por uno" },
];
function Problema({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="El punto de partida" titulo="Hoy las compras no tienen un sistema ni trazabilidad" />
      <div className="mt-[90px] grid grid-cols-3 gap-10">
        {DATOS.map((d, i) => (
          <Entra key={d.cifra} t={t} en={m[i]}>
            <div className="h-full rounded-xl border border-slate-200 bg-surface px-10 py-10 shadow-card">
              <p className="text-[96px] font-semibold leading-none tracking-tight text-slate-900">{d.cifra}</p>
              <p className="mt-5 text-[30px] leading-snug text-slate-600">{d.texto}</p>
            </div>
          </Entra>
        ))}
      </div>
    </Lienzo>
  );
}

// 3 · Qué es
const PUNTOS_QUE_ES = ["Un solo lugar para todo el circuito", "Cada persona ve lo que le toca", "Una acción clara por responsable"];
function Check() {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
      <IconCheck className="h-6 w-6" />
    </span>
  );
}
function QueEs({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="Qué es SICS" titulo="Cada pedido tiene su responsable" />
      <ul className="mt-12 space-y-6">
        {PUNTOS_QUE_ES.map((p, i) => (
          <li key={p}>
            <Entra t={t} en={m[i]} className="flex items-center gap-5 text-[32px] font-medium text-slate-800">
              <Check />
              {p}
            </Entra>
          </li>
        ))}
      </ul>
      <Entra t={t} en={m[0]} className="absolute right-[96px] top-[200px] w-[820px]">
        <Navegador src={tablero} alt="Tablero de SICS en una computadora" ancho={1360} alto={600} />
      </Entra>
      <Entra t={t} en={m[3]} className="absolute right-[70px] top-[430px]">
        <Celular zoom={0.95} alto="34rem">
          <Tablero conAviso={false} />
        </Celular>
      </Entra>
      <Entra t={t} en={m[3]} className="absolute left-[96px] top-[480px] w-[560px]">
        <p className="text-[30px] font-medium text-slate-500">En compu o celular, el mismo sistema.</p>
      </Entra>
    </Lienzo>
  );
}

// 4 · Pedir
const PUNTOS_PEDIR = [
  "El catálogo sugiere mientras escribís",
  "Archivo de referencia y certificado de calidad por artículo",
  "Se puede editar o anular hasta que Compras la toma",
];
function Pedir({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="Pedir" titulo="Pedir es completar un formulario" />
      <Entra t={t} en={m[0]} className="absolute left-[96px] top-[250px] w-[860px]">
        <Navegador src={nuevaSic} alt="Formulario de Nueva SIC con un artículo y las sugerencias del catálogo" ancho={1360} alto={700} />
      </Entra>
      <ol className="absolute left-[1010px] top-[280px] w-[500px] space-y-8">
        {PUNTOS_PEDIR.map((p, i) => (
          <li key={p}>
            <Entra t={t} en={m[i + 1]} className="flex gap-5 text-[30px] leading-snug text-slate-700">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-[24px] font-semibold text-on-primary">
                {i + 1}
              </span>
              {p}
            </Entra>
          </li>
        ))}
      </ol>
    </Lienzo>
  );
}

// 5 · El circuito: un pedido recorre los carriles del flujograma (docs/flujograma-sic-src/make_html.py, ROWS).
const CARRILES: { carril: Carril; etiqueta: string }[] = [
  { carril: "emisor", etiqueta: "Emisor" },
  { carril: "jefe", etiqueta: "Jefe de área" },
  { carril: "compras", etiqueta: "Compras" },
  { carril: "gerencia", etiqueta: "Gerencia" },
  { carril: "panol", etiqueta: "Pañol" },
];
const PASOS: { titulo: string; carril: number; condicional?: boolean }[] = [
  { titulo: "Pedido", carril: 0 },
  { titulo: "Visto bueno", carril: 1 },
  { titulo: "Revisión", carril: 2 },
  { titulo: "Cotización", carril: 2 },
  { titulo: "Validación técnica", carril: 0 },
  { titulo: "Si supera el tope", carril: 3, condicional: true },
  { titulo: "Orden de compra", carril: 2 },
  { titulo: "Recepción", carril: 4 },
  { titulo: "Cierre con factura", carril: 2 },
];
const C = { x0: 312, dx: 134, y0: 236, dy: 110, w: 122, h: 72 };
const centro = (i: number) => ({ x: C.x0 + i * C.dx + C.w / 2, y: C.y0 + PASOS[i].carril * C.dy + C.h / 2 });

function Circuito({ t, m }: PropsEscena) {
  const hechos = m.slice(0, 9).filter((x) => t >= x).length; // pasos alcanzados (0–9)
  const actual = hechos - 1;
  const final = llego(t, m[9]);
  const ficha = actual >= 0 ? centro(actual) : centro(0);
  return (
    <Lienzo className="pt-[56px]">
      <Encabezado t={t} etiqueta="El circuito" titulo="Nueve pasos, de punta a punta" />
      {/* Carriles */}
      {CARRILES.map((c, i) => (
        <div
          key={c.carril}
          className={cn("absolute left-[96px] right-[96px] flex items-center rounded-lg", i % 2 === 0 ? "bg-slate-50" : "bg-surface")}
          style={{ top: C.y0 - 23 + i * C.dy, height: C.dy }}
        >
          <Rol carril={c.carril} etiqueta={c.etiqueta} className="ml-5 w-[180px] !text-[20px]" />
        </div>
      ))}
      {/* Flechas entre pasos: se dibujan a medida que el pedido avanza */}
      <svg className="absolute inset-0" width={1600} height={900} aria-hidden="true">
        {PASOS.slice(0, -1).map((_, i) => {
          const a = centro(i);
          const b = centro(i + 1);
          const xm = (a.x + b.x) / 2;
          return (
            <path
              key={i}
              d={`M ${a.x + C.w / 2} ${a.y} H ${xm} V ${b.y} H ${b.x - C.w / 2}`}
              pathLength={1}
              fill="none"
              strokeWidth={3}
              strokeDasharray="1"
              strokeDashoffset={hechos > i + 1 ? 0 : 1}
              className="stroke-slate-400 transition-[stroke-dashoffset] duration-slow ease-out-expo motion-reduce:transition-none"
            />
          );
        })}
      </svg>
      {/* Pasos */}
      {PASOS.map((p, i) => {
        const estado = i < actual || final ? "hecho" : i === actual ? "actual" : "pendiente";
        return (
          <div
            key={p.titulo}
            className={cn(
              "absolute flex flex-col items-center justify-center rounded-lg border-2 px-2 text-center text-[19px] font-semibold leading-tight transition-colors duration-slow",
              estado === "hecho" && "border-primary bg-primary-soft text-primary",
              estado === "actual" && "border-attention bg-attention-soft text-attention-strong shadow-pop",
              estado === "pendiente" && "border-slate-200 bg-surface text-slate-400",
              p.condicional && estado !== "actual" && "border-dashed"
            )}
            style={{ left: C.x0 + i * C.dx, top: C.y0 + p.carril * C.dy, width: C.w, height: C.h }}
          >
            <span className="text-[15px] font-medium opacity-80">{i + 1}</span>
            {p.titulo}
          </div>
        );
      })}
      {/* El pedido que viaja */}
      <div
        className={cn(
          "absolute left-0 top-0 transition-[transform,opacity] duration-slow ease-out-expo motion-reduce:transition-none",
          actual >= 0 && !final ? "opacity-100" : "opacity-0"
        )}
        style={{ transform: `translate(${ficha.x - 58}px, ${ficha.y - C.h / 2 - 44}px)` }}
        aria-hidden="true"
      >
        <span className="flex w-[116px] items-center justify-center gap-2 rounded-full bg-attention px-3 py-1.5 text-[18px] font-semibold text-surface shadow-pop">
          <IconPackage className="h-5 w-5" />
          SIC
        </span>
      </div>
    </Lienzo>
  );
}

// 6 · Roles y formas de comprar
const ROLES: { carril: Carril; texto: string; etiqueta?: string }[] = [
  { carril: "emisor", texto: "Pide lo que necesita", etiqueta: "Operativo" },
  { carril: "jefe", texto: "Aprueba lo de su área" },
  { carril: "compras", texto: "Cotiza y compra" },
  { carril: "gerencia", texto: "Aprueba si se supera el tope" },
  { carril: "panol", texto: "Recibe la mercadería" },
];
const TIPOS = [
  { nombre: "Normal", texto: "Con cotización" },
  { nombre: "Directa", texto: "Sin cotización" },
  { nombre: "Cuenta corriente", texto: "Proveedor habilitado" },
];
function Roles({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="Gobernanza · roles" titulo="Cada rol tiene su parte" />
      <ul className="mt-14 w-[740px]">
        {ROLES.map((r, i) => (
          <li key={r.carril}>
            <Entra t={t} en={m[i]} className="flex items-center gap-7 border-b border-slate-100 py-6">
              <Rol carril={r.carril} etiqueta={r.etiqueta} className="w-[220px] shrink-0 !py-3 !text-[24px]" />
              <span className="text-[34px] leading-tight text-slate-700">{r.texto}</span>
            </Entra>
          </li>
        ))}
      </ul>
      <div className="absolute left-[880px] top-[300px] w-[624px]">
        <Entra t={t} en={m[5]}>
          <p className="text-[28px] font-medium text-slate-500">Tres formas de comprar</p>
        </Entra>
        <div className="mt-5 space-y-5">
          {TIPOS.map((tp, i) => (
            <Entra key={tp.nombre} t={t} en={m[6 + i]}>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-surface px-8 py-6 shadow-card">
                <span className="text-[32px] font-semibold text-slate-900">{tp.nombre}</span>
                <span className="text-[26px] text-slate-600">{tp.texto}</span>
              </div>
            </Entra>
          ))}
        </div>
      </div>
    </Lienzo>
  );
}

// 7 · Permisos (lib/constants.ts CAN_SEE_AMOUNTS, lib/modules.ts, middleware.ts)
const REGLAS = [
  { icono: IconEye, titulo: "Montos privados", texto: "Los ven Compras, Gerencia, el Administrador y el jefe del área." },
  { icono: IconLayers, titulo: "Módulos a medida", texto: "Cada usuario, solo sus módulos." },
  { icono: IconSettings, titulo: "Reglas en la base de datos", texto: "Se aplican en el servidor, no en la pantalla." },
  { icono: IconUsers, titulo: "Ingreso controlado", texto: "Con Google y rol asignado; se cierra a los 30 min sin uso." },
];
function Permisos({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="Gobernanza · permisos" titulo="Cada quien ve lo que le corresponde" />
      <div className="mt-14 grid grid-cols-2 gap-8">
        {REGLAS.map((r, i) => (
          <Entra key={r.titulo} t={t} en={m[i]} como="crecer">
            <div className="flex h-full gap-6 rounded-xl border border-slate-200 bg-surface px-9 py-8 shadow-card">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <r.icono className="h-8 w-8" />
              </span>
              <div>
                <p className="text-[32px] font-semibold text-slate-900">{r.titulo}</p>
                <p className="mt-2 text-[26px] leading-snug text-slate-600">{r.texto}</p>
              </div>
            </div>
          </Entra>
        ))}
      </div>
    </Lienzo>
  );
}

// 8 · Trazabilidad: recorrido real de una SIC (sics-demo.ts, RECORRIDO), sin personas.
function Trazabilidad({ t, m }: PropsEscena) {
  const desde = m[1] ?? 2;
  const hasta = m[2] ?? desde + 3;
  const paso = (hasta - desde) / RECORRIDO.length;
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="Trazabilidad" titulo="Se sabe dónde está cada pedido" />
      <Entra t={t} en={m[0]} className="absolute left-[96px] top-[260px] w-[820px]">
        <Navegador src={detalle} alt="Detalle de una SIC cerrada con su recorrido paso a paso" ancho={1360} alto={700} />
      </Entra>
      <ol className="absolute left-[980px] top-[250px] w-[524px]">
        {RECORRIDO.map((r, i) => (
          <li key={r.estado}>
            <Entra t={t} en={desde + i * paso} como="aparecer" className="relative flex items-center gap-5 py-[9px]">
              {i < RECORRIDO.length - 1 && <span aria-hidden="true" className="absolute left-[15px] top-[40px] h-[34px] w-[2px] bg-slate-200" />}
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                <IconCheck className="h-5 w-5" />
              </span>
              <span className="origin-left scale-[1.35]">
                <StatusBadge status={r.estado} />
              </span>
              <span className="ml-auto text-[20px] tabular-nums text-slate-500">{r.rol}</span>
            </Entra>
          </li>
        ))}
      </ol>
      <Entra t={t} en={m[2]} className="absolute right-[96px] top-[690px] w-[524px]">
        <p className="text-[28px] font-medium leading-snug text-slate-700">Quién actuó, cuándo y en qué estado quedó.</p>
      </Entra>
    </Lienzo>
  );
}

// 9 · Más que compras (lib/modules.ts; Obras: app/(app)/obras)
const MODULOS: { titulo: string; texto: string }[] = [
  { titulo: "Proveedores y catálogo", texto: "Agenda por rubro y artículos que se sugieren al pedir." },
  { titulo: "Contratos", texto: "Alquileres con cuotas, vencimientos y facturas." },
  { titulo: "Personal", texto: "Padrón con altas, bajas y licencias." },
  { titulo: "Roster", texto: "Quién está en sitio y quién de franco, con las horas." },
  { titulo: "Obras", texto: "El plan de cada obra, importado desde Primavera." },
];
function Modulos({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="Más allá de compras" titulo="Más que compras" />
      <p className="mt-3 text-[30px] text-slate-600">Los mismos permisos, para otras áreas.</p>
      <div className="mt-12 grid grid-cols-3 gap-8">
        {MODULOS.map((md, i) => (
          <Entra key={md.titulo} t={t} en={m[i]} como="crecer">
            <div className="h-full rounded-xl border border-slate-200 bg-surface px-8 py-8 shadow-card">
              <p className="text-[32px] font-semibold leading-tight text-slate-900">{md.titulo}</p>
              <p className="mt-3 text-[25px] leading-snug text-slate-600">{md.texto}</p>
            </div>
          </Entra>
        ))}
      </div>
    </Lienzo>
  );
}

// 10 · Cierre
const HOY = ["Circuito de pedido a factura", "Permisos por rol y por módulo", "Recorrido: quién hizo qué y cuándo", "Contratos, Personal, Roster y Obras"];
const PROXIMO = ["Liquidación mensual de cuenta corriente", "Recursos Humanos, Logística y Administración"];
function Cierre({ t, m }: PropsEscena) {
  return (
    <Lienzo>
      <Encabezado t={t} etiqueta="Cierre" titulo="Hoy y lo que viene" />
      <div className="mt-12 grid grid-cols-2 gap-16">
        <Entra t={t} en={m[0]}>
          <p className="text-[26px] font-medium text-slate-500">Ya funciona</p>
          <ul className="mt-5 space-y-5">
            {HOY.map((x) => (
              <li key={x} className="flex items-center gap-5 text-[30px] font-medium text-slate-800">
                <Check />
                {x}
              </li>
            ))}
          </ul>
        </Entra>
        <Entra t={t} en={m[1]}>
          <p className="text-[26px] font-medium text-slate-500">Lo que viene</p>
          <ul className="mt-5 space-y-5">
            {PROXIMO.map((x) => (
              <li key={x} className="flex items-center gap-5 text-[30px] font-medium text-slate-800">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[26px] font-semibold text-slate-700">
                  →
                </span>
                {x}
              </li>
            ))}
          </ul>
        </Entra>
      </div>
      <Entra t={t} en={m[2]} como="aparecer" className="absolute inset-x-0 bottom-0">
        <div className="flex items-center justify-between bg-inverse px-[96px] pb-24 pt-12">
          <img src="/brand/logo-completo-negativo.svg" alt="Servicios Industriales" className="h-[64px] w-auto" />
          <p className="text-[44px] font-semibold text-on-inverse">Muchas gracias</p>
        </div>
      </Entra>
    </Lienzo>
  );
}

export const ESCENAS_VISTA: Record<string, (p: PropsEscena) => JSX.Element> = {
  apertura: Apertura,
  problema: Problema,
  "que-es": QueEs,
  pedir: Pedir,
  circuito: Circuito,
  roles: Roles,
  permisos: Permisos,
  trazabilidad: Trazabilidad,
  modulos: Modulos,
  cierre: Cierre,
};
