import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import InfoTip from "@/components/ui/InfoTip";
import { cardClass } from "@/components/ui/Card";
import { buttonClass } from "@/components/ui/Button";
import DonutChart from "@/components/charts/DonutChart";
import LineChart from "@/components/charts/LineChart";
import {
  IconArrowRight,
  IconBadge,
  IconBarChart,
  IconCalendar,
  IconCheck,
  IconFileText,
  IconGrid,
  IconLayers,
  IconPackage,
  IconPlusCircle,
  IconReceipt,
  IconSearch,
  IconTruck,
  IconUsers,
} from "@/components/icons";
import { cn } from "@/lib/cn";
import { eyebrowClass, tabClass, tabCountClass, tabListClass } from "@/lib/ui";
import { CAN_CREATE_SIC, CAN_SEE_AMOUNTS, ROLE_LABELS, STATUS_LABELS, effectiveRole } from "@/lib/constants";
import { MODULES, hasModule, type ModuleKey } from "@/lib/modules";
import { getPendingSicsCount, getPendingSicsList, PENDING_STATUSES_BY_ROLE } from "@/lib/pendingSics";
import { contractAlerts } from "@/lib/contracts";
import {
  GRUPOS_ESTADO,
  PERIODOS,
  cierresPorMes,
  formatMontoCorto,
  lastMonths,
  monthStartIso,
  montoPartes,
  parsePeriodo,
  type Cierre,
  type Periodo,
} from "@/lib/inicio";

export const dynamic = "force-dynamic";

type InicioSearchParams = { tab?: string; periodo?: string };

const TZ = "America/Argentina/Buenos_Aires";
const todayFmt = new Intl.DateTimeFormat("es-AR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const activityFmt = new Intl.DateTimeFormat("es-AR", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const MODULE_ICONS: Partial<Record<ModuleKey, ReactNode>> = {
  proveedores: <IconTruck />,
  catalogo: <IconPackage />,
  contratos: <IconFileText />,
  personal: <IconUsers />,
  roster: <IconCalendar />,
  remitos: <IconReceipt />,
  "recursos-humanos": <IconBadge />,
  logistica: <IconPackage />,
  administracion: <IconBarChart />,
};

/** La misma URL del Inicio con otros parámetros (los valores por defecto no se escriben). */
function inicioHref(params: InicioSearchParams) {
  const sp = new URLSearchParams();
  if (params.tab && params.tab !== "resumen") sp.set("tab", params.tab);
  if (params.periodo && params.periodo !== "6") sp.set("periodo", params.periodo);
  const qs = sp.toString();
  return qs ? `/inicio?${qs}` : "/inicio";
}

/** Widget del Inicio: cabecera con título (+ aclaración) y un control a la derecha. */
function Widget({ title, info, action, children }: { title: string; info?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={cardClass({ padding: "none", className: "flex flex-col" })}>
      <div className="flex min-h-14 items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-[15px] font-semibold text-slate-900">{title}</h3>
          {info && <InfoTip>{info}</InfoTip>}
        </div>
        {action}
      </div>
      <div className="flex-1 p-5">{children}</div>
    </section>
  );
}

function WidgetError() {
  return (
    <p role="alert" className="flex h-full items-center justify-center py-10 text-center text-sm text-slate-500">
      No se pudieron cargar estos datos. Probá recargar la página.
    </p>
  );
}

/** Cifra del resumen: número grande, rótulo y período (como los indicadores de un launchpad). */
function Kpi({ value, label, hint, href, highlight }: { value: number; label: string; hint: string; href: string; highlight?: boolean }) {
  return (
    <Link
      href={href}
      className="group flex flex-col items-center justify-center px-3 py-5 text-center transition-colors duration-fast hover:bg-slate-50 lg:flex-1 lg:border-l lg:border-dashed lg:border-slate-300 lg:first:border-l-0"
    >
      <span className={cn("text-4xl font-light tabular-nums leading-none sm:text-5xl", highlight ? "text-attention-strong" : "text-slate-700")}>
        {value.toLocaleString("es-AR")}
      </span>
      <span className="mt-3 text-sm text-slate-700 group-hover:text-primary">{label}</span>
      <span className="mt-1 text-xs text-slate-500">{hint}</span>
    </Link>
  );
}

export default async function InicioPage({ searchParams }: { searchParams: InicioSearchParams }) {
  const profile = await getCurrentProfile();
  if (!profile || !profile.role) redirect("/login");
  const role = effectiveRole(profile)!;
  const supabase = createClient();

  const tab = searchParams.tab === "modulos" ? "modulos" : "resumen";
  const periodo: Periodo = parsePeriodo(searchParams.periodo);
  const months = lastMonths(periodo);
  const currentMonth = months[months.length - 1];

  // Mismo criterio que el Tablero: con "Ver todas las SIC" también ve montos.
  const showAmounts = CAN_SEE_AMOUNTS.includes(role) || hasModule(profile, "ver-todas-sic");
  const canSeeCerts = hasModule(profile, "certificados");
  const canContracts = hasModule(profile, "contratos");
  const hasPendingRole = (PENDING_STATUSES_BY_ROLE[role] ?? []).length > 0;

  // Conteos exactos por tramo (la RLS decide qué SIC cuenta cada uno): no traen filas, así que no tienen tope.
  const countByGroup = GRUPOS_ESTADO.map((g) =>
    supabase.from("sics").select("id", { count: "exact", head: true }).in("status", g.statuses)
  );
  // Cierres del período: el evento de paso a "cerrada" da la fecha real de cierre.
  const cierresSelect = showAmounts
    ? "sic_id, created_at, sic:sics!inner(status, currency, finance:sic_finance(final_amount))"
    : "sic_id, created_at, sic:sics!inner(status, currency)";

  const [groupCounts, emitidasRes, cierresRes, pendingCount, pendingList, certRes, plantRes, obrasRes, contractsRes, docsRes, instRes, alertsRes] =
    await Promise.all([
      Promise.all(countByGroup),
      supabase.from("sics").select("id", { count: "exact", head: true }).gte("created_at", monthStartIso(currentMonth.key)),
      supabase
        .from("sic_events")
        .select(cierresSelect)
        .eq("to_status", "cerrada")
        .eq("sic.status", "cerrada")
        .gte("created_at", monthStartIso(months[0].key))
        .order("created_at", { ascending: false }),
      hasPendingRole ? getPendingSicsCount(supabase, role, profile.id, profile.plant_id) : Promise.resolve(0),
      hasPendingRole ? getPendingSicsList(supabase, role, profile.id, profile.plant_id, 5) : Promise.resolve([]),
      canSeeCerts ? supabase.rpc("get_pending_quality_certificates") : Promise.resolve({ data: [] as { sic_id: string }[] }),
      profile.plant_id ? supabase.from("plants").select("name").eq("id", profile.plant_id).maybeSingle() : Promise.resolve({ data: null }),
      supabase.rpc("obras_access"),
      canContracts
        ? supabase.from("contracts").select("id, end_date, notice_days, returned, voided_at, renewal_type")
        : Promise.resolve({ data: [] }),
      canContracts ? supabase.from("contract_documents").select("id, contract_id, expires_at") : Promise.resolve({ data: [] }),
      canContracts ? supabase.from("contract_installments").select("id, contract_id, status") : Promise.resolve({ data: [] }),
      canContracts ? supabase.from("contract_alerts").select("kind, target_id") : Promise.resolve({ data: [] }),
    ]);

  // Si una consulta falla, el widget lo dice en vez de mostrar ceros como si fueran datos.
  const estadosError = groupCounts.some((g) => g.error);
  const cierresError = !!cierresRes.error;
  if (estadosError || cierresError || emitidasRes.error) {
    console.error("Inicio: falló una consulta", {
      estados: groupCounts.find((g) => g.error)?.error?.message,
      cierres: cierresRes.error?.message,
      emitidas: emitidasRes.error?.message,
    });
  }

  // Por estado (aro).
  const segments = GRUPOS_ESTADO.map((g, i) => ({
    key: g.key,
    label: g.label,
    value: groupCounts[i].count ?? 0,
    color: g.color,
    href: g.activa ? "/dashboard" : "/dashboard?vista=historial",
  }));
  const activas = segments.filter((_, i) => GRUPOS_ESTADO[i].activa).reduce((sum, s) => sum + s.value, 0);

  // Compras concretadas (línea): monto de las cerradas por mes de cierre; sin permiso de montos, la cantidad.
  type CierreRow = {
    sic_id: string;
    created_at: string;
    sic: { status: string; currency: string; finance?: { final_amount: number | null } | null } | null;
  };
  const cierres: Cierre[] = ((cierresRes.data ?? []) as unknown as CierreRow[]).map((r) => ({
    sic_id: r.sic_id,
    created_at: r.created_at,
    currency: r.sic?.currency ?? "ARS",
    amount: r.sic?.finance?.final_amount ?? null,
  }));
  const { serie: compras, otras } = cierresPorMes(cierres, months, showAmounts ? "monto" : "cantidad");
  const comprasTotal = compras.reduce((sum, d) => sum + d.value, 0);
  const cerradasMes = cierresPorMes(cierres, months, "cantidad").serie[months.length - 1].value;

  const certCount = new Set((certRes.data ?? []).map((r) => r.sic_id)).size;
  const alertCount = canContracts
    ? contractAlerts({
        contracts: contractsRes.data ?? [],
        documents: docsRes.data ?? [],
        installments: instRes.data ?? [],
        attended: alertsRes.data ?? [],
      }).total
    : 0;

  const kpis = [
    hasPendingRole && { label: "Esperan tu acción", hint: "Ahora", value: pendingCount, href: "/dashboard?filter=mia", highlight: pendingCount > 0 },
    !estadosError && { label: "SIC activas", hint: "En curso", value: activas, href: "/dashboard" },
    !emitidasRes.error && { label: "Emitidas", hint: `En ${currentMonth.name}`, value: emitidasRes.count ?? 0, href: "/dashboard" },
    !cierresError && { label: "Cerradas", hint: `En ${currentMonth.name}`, value: cerradasMes, href: "/dashboard?vista=historial" },
    canSeeCerts && { label: "Sin certificado", hint: "De calidad", value: certCount, href: "/dashboard?filter=certificados", highlight: certCount > 0 },
    canContracts && { label: "Avisos de contratos", hint: "Sin atender", value: alertCount, href: "/contratos", highlight: alertCount > 0 },
  ].filter((k): k is { label: string; hint: string; value: number; href: string; highlight?: boolean } => !!k);

  const accesos: { href: string; title: string; description: string; icon: ReactNode }[] = [
    { href: "/dashboard", title: "SIC", description: "Tablero de solicitudes internas de compra.", icon: <IconGrid /> },
    ...(CAN_CREATE_SIC.includes(role)
      ? [{ href: "/sic/nueva", title: "Nueva SIC", description: "Emitir una solicitud de compra.", icon: <IconPlusCircle /> }]
      : []),
    ...(obrasRes.data ? [{ href: "/obras", title: "Obras", description: "Obras y sus ítems de proyecto.", icon: <IconLayers /> }] : []),
    ...MODULES.filter((m) => m.href && hasModule(profile, m.key)).map((m) => ({
      href: m.href!,
      title: m.title,
      description: m.description,
      icon: MODULE_ICONS[m.key] ?? <IconGrid />,
    })),
  ];

  const firstName = (profile.full_name ?? "").trim().split(/\s+/)[0] || profile.email.split("@")[0];
  const today = todayFmt.format(new Date());
  const plantName = plantRes.data?.name;
  const total = montoPartes(comprasTotal);
  const periodoTxt = `Últimos ${periodo} meses`;

  return (
    <div className="mx-auto max-w-6xl">
      {/* Banda de portada: saludo y búsqueda de SIC (va al Tablero, como la búsqueda de la barra superior). */}
      <header className="hero-band -mt-6 pb-20 pt-6 sm:pb-24">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <p className={cn(eyebrowClass, "first-letter:uppercase")}>{today}</p>
            <h1 className="mt-1 text-balance text-2xl font-bold leading-tight text-slate-900">Hola, {firstName}</h1>
            <p className="mt-1 text-[13px] text-slate-600">{[ROLE_LABELS[role], plantName].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
            <form action="/dashboard" method="get" role="search" className="flex min-w-0 flex-1 rounded-lg shadow-card md:w-96 md:flex-none">
              <label htmlFor="inicio-buscar" className="sr-only">
                Buscar SIC
              </label>
              <input
                id="inicio-buscar"
                name="q"
                type="search"
                placeholder="Buscar SIC por código, asunto o ítem"
                className="min-h-11 min-w-0 flex-1 rounded-l-lg border border-r-0 border-slate-300 bg-surface px-3 text-sm transition-colors duration-fast hover:border-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 sm:min-h-10"
              />
              <button
                type="submit"
                aria-label="Buscar"
                className="press flex min-h-11 w-11 shrink-0 items-center justify-center rounded-r-lg border border-primary bg-primary text-on-primary transition-colors duration-fast hover:border-primary-hover hover:bg-primary-hover sm:min-h-10 sm:w-10"
              >
                <IconSearch />
              </button>
            </form>
            {CAN_CREATE_SIC.includes(role) && (
              <Link href="/sic/nueva" className={buttonClass({ variant: "secondary", size: "lg" })}>
                <IconPlusCircle className="h-4 w-4" />
                Nueva SIC
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Resumen apoyado sobre la banda. */}
      <section className={cardClass({ padding: "none", className: "relative -mt-14 sm:-mt-16" })}>
        <nav aria-label="Inicio" className={cn(tabListClass, "px-5 pt-3")}>
          <Link
            href={inicioHref({ tab: "resumen", periodo: searchParams.periodo })}
            scroll={false}
            className={tabClass(tab === "resumen")}
            aria-current={tab === "resumen" ? "page" : undefined}
          >
            Resumen
          </Link>
          <Link
            href={inicioHref({ tab: "modulos", periodo: searchParams.periodo })}
            scroll={false}
            className={tabClass(tab === "modulos")}
            aria-current={tab === "modulos" ? "page" : undefined}
          >
            Módulos
            <span className={tabCountClass}>{accesos.length}</span>
          </Link>
        </nav>

        {tab === "resumen" ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex">
            {kpis.map((k) => (
              <Kpi key={k.label} {...k} />
            ))}
          </div>
        ) : (
          <ul className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {accesos.map((a) => (
              <li key={a.href}>
                <Link
                  href={a.href}
                  className="group flex h-full items-start gap-3 rounded-lg border border-slate-200 p-4 transition-colors duration-fast hover:border-primary/60"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">{a.icon}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900 group-hover:text-primary">{a.title}</span>
                    <span className="mt-0.5 block text-[13px] text-slate-500">{a.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <h2 className="mb-3 mt-8 text-lg font-semibold text-slate-900">Indicadores</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        <Widget
          title="SIC por estado"
          action={
            <Link href="/dashboard" className={buttonClass({ variant: "link", size: "sm", className: "shrink-0" })}>
              Ver SIC
            </Link>
          }
        >
          {estadosError ? (
            <WidgetError />
          ) : (
            <DonutChart segments={segments} centerLabel="SIC en total" label="Cantidad de SIC por estado" />
          )}
        </Widget>

        <Widget
          title={showAmounts ? "Compras concretadas" : "SIC cerradas"}
          info={
            showAmounts ? (
              <>
                Suma del monto final de las SIC cerradas en cada mes (por la fecha de cierre), en pesos. Solo suma las SIC cuyo monto
                podés ver.
                {otras.length > 0 &&
                  ` No incluye otras monedas: ${otras.map((o) => `${o.currency} ${o.total.toLocaleString("es-AR")}`).join(" · ")}.`}
              </>
            ) : (
              "Cantidad de SIC cerradas en cada mes, por la fecha de cierre."
            )
          }
          action={
            <nav aria-label="Período" className="flex shrink-0 gap-0.5 rounded-lg bg-slate-100 p-0.5">
              {PERIODOS.map((p) => (
                <Link
                  key={p}
                  href={inicioHref({ tab, periodo: String(p) })}
                  scroll={false}
                  aria-current={p === periodo ? "true" : undefined}
                  aria-label={`Últimos ${p} meses`}
                  className={cn(
                    "flex min-h-9 items-center rounded-md px-2.5 text-xs font-medium tabular-nums transition-colors duration-fast sm:min-h-7",
                    p === periodo ? "bg-surface text-primary shadow-card" : "text-slate-600 hover:text-primary"
                  )}
                >
                  {p}M
                </Link>
              ))}
            </nav>
          }
        >
          {cierresError ? (
            <WidgetError />
          ) : (
            <>
              <p className="flex items-baseline gap-1.5">
                {showAmounts ? (
                  <>
                    <span className="text-xl font-light text-slate-500">$</span>
                    <span className="text-5xl font-light tabular-nums leading-none text-slate-900">{total.value}</span>
                    <span className="text-sm text-slate-500">{[total.unit, "ARS"].filter(Boolean).join(" ")}</span>
                  </>
                ) : (
                  <>
                    <span className="text-5xl font-light tabular-nums leading-none text-slate-900">{comprasTotal}</span>
                    <span className="text-sm text-slate-500">SIC</span>
                  </>
                )}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">{periodoTxt}</p>
              <LineChart
                className="mt-6"
                data={compras}
                format={showAmounts ? formatMontoCorto : undefined}
                label={showAmounts ? `Monto de las SIC cerradas por mes, ${periodoTxt.toLowerCase()}` : `SIC cerradas por mes, ${periodoTxt.toLowerCase()}`}
                valueHeader={showAmounts ? "Monto" : "SIC"}
              />
            </>
          )}
        </Widget>

        <Widget
          title="Actividad pendiente"
          action={
            pendingCount > pendingList.length ? (
              <Link href="/dashboard?filter=mia" className={buttonClass({ variant: "link", size: "sm", className: "shrink-0" })}>
                Ver las {pendingCount}
              </Link>
            ) : undefined
          }
        >
          {pendingList.length > 0 ? (
            <ul className="-my-2 divide-y divide-slate-200">
              {pendingList.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/sic/${s.id}`}
                    className="group -mx-2 flex items-start gap-3 rounded-lg px-2 py-3 transition-colors duration-fast hover:bg-slate-50"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-attention-soft text-attention-strong">
                      <IconFileText className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-attention-strong">{STATUS_LABELS[s.status]}</span>
                      <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
                        {activityFmt.format(new Date(s.updated_at))} · {s.code}
                      </span>
                      <span className="mt-1 line-clamp-2 block text-sm text-slate-900 group-hover:text-primary">{s.subject}</span>
                    </span>
                    <IconArrowRight className="mt-3 h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-primary" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-6 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <IconCheck className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-medium text-slate-900">Nada espera tu acción</p>
              <p className="mt-0.5 text-[13px] text-slate-500">
                {hasPendingRole ? "Cuando una SIC te necesite, aparece acá." : `Tu rol (${ROLE_LABELS[role]}) no aprueba SIC.`}
              </p>
            </div>
          )}
        </Widget>
      </div>
    </div>
  );
}
