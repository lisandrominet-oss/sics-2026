import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import PageHeader from "@/components/ui/PageHeader";
import DashboardControls from "@/components/DashboardControls";
import SicsList, { type SicRow } from "@/components/SicsList";
import { Skeleton } from "@/components/ui/Skeleton";
import { buttonClass } from "@/components/ui/Button";
import Pagination from "@/components/ui/Pagination";
import { IconPlusCircle } from "@/components/icons";
import { numClass, segmentClass, tabClass, tabCountClass, tabListClass } from "@/lib/ui";
import { CAN_CREATE_SIC, CAN_SEE_AMOUNTS, HISTORY_STATUSES, PROJECT_TALLER, SORT_OPTIONS, effectiveRole } from "@/lib/constants";
import { hasModule } from "@/lib/modules";
import { PENDING_STATUSES_BY_ROLE, applyPendingFilter, getPendingSicsCount } from "@/lib/pendingSics";

// SIC por página del Tablero: solo se traen esas filas (?pagina=N); el resto queda a un clic.
const PAGE_SIZE = 25;
const SORT_COLUMNS = new Set(SORT_OPTIONS.map((o) => o.value));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DashboardSearchParams = {
  filter?: string;
  q?: string;
  sort?: string;
  dir?: string;
  vista?: string;
  proyecto?: string;
  item?: string;
  pagina?: string;
};

/** La misma URL del Tablero con otra página (la 1 no lleva parámetro). */
function pageHref(searchParams: DashboardSearchParams, page: number) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (key !== "pagina" && typeof value === "string" && value) sp.set(key, value);
  }
  if (page > 1) sp.set("pagina", String(page));
  const qs = sp.toString();
  return qs ? `/dashboard?${qs}` : "/dashboard";
}

export default async function DashboardPage({ searchParams }: { searchParams: DashboardSearchParams }) {
  const profile = await getCurrentProfile();
  if (!profile || !profile.role) redirect("/login");
  const role = effectiveRole(profile)!;

  const supabase = createClient();
  const canSeeCerts = hasModule(profile, "certificados");
  // "Historial" = SIC que ya no avanzan (cerradas, anuladas, rechazadas); el resto es "activas".
  const showHistory = searchParams.vista === "historial";
  const showPending = !showHistory && searchParams.filter === "mia";
  const isAreaRole = role === "area" || role === "operativo";
  const canHaveOwn = isAreaRole;
  // Con el permiso "Ver todas las SIC" también ve montos (aunque sea operativo).
  const showAmounts = CAN_SEE_AMOUNTS.includes(role) || hasModule(profile, "ver-todas-sic");
  const showMine = searchParams.filter === "mias" && canHaveOwn;
  const showPendingCerts = !showHistory && searchParams.filter === "certificados" && canSeeCerts;
  const pendingStatuses = PENDING_STATUSES_BY_ROLE[role] ?? [];

  const searchQuery = (searchParams.q ?? "").trim();
  // Quien no ve montos no puede ordenar por monto (ni siquiera por URL): el orden revelaría los importes.
  const requestedSort = SORT_COLUMNS.has(searchParams.sort ?? "") ? searchParams.sort! : "updated_at";
  const sortColumn = requestedSort === "final_amount" && !showAmounts ? "updated_at" : requestedSort;
  const sortDir: "asc" | "desc" = searchParams.dir === "asc" ? "asc" : "desc";
  // Filtro por proyecto y por ítem de obra (el ítem incluye todo lo que cuelga de él, por la ruta de ancestros).
  const projectFilter =
    searchParams.proyecto === PROJECT_TALLER || UUID_RE.test(searchParams.proyecto ?? "") ? searchParams.proyecto! : "";
  const itemFilter = projectFilter && projectFilter !== PROJECT_TALLER && UUID_RE.test(searchParams.item ?? "") ? searchParams.item! : null;
  const requestedPage = Number.parseInt(searchParams.pagina ?? "", 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 1 ? requestedPage : 1;
  const rangeFrom = (page - 1) * PAGE_SIZE;

  const { data: certRows } = canSeeCerts
    ? await supabase.rpc("get_pending_quality_certificates")
    : { data: [] as { sic_id: string }[] | null };
  const certSicIds = Array.from(new Set((certRows ?? []).map((r) => r.sic_id)));

  // El monto vive en sic_finance (con RLS por rol); solo se pide a quien puede verlo.
  const financeEmbed = showAmounts ? ", finance:sic_finance(final_amount)" : "";
  const nodeEmbed = itemFilter ? ", project_node:project_nodes!inner(code, name, path)" : ", project_node:project_nodes(code, name)";
  let query = supabase
    .from("sics")
    .select(
      `id, code, subject, status, currency, created_at, updated_at, needed_by_date, department, requester_id, on_behalf_of, purchase_type, plant_id, plants(name, prefix), project_id, project_node_id, project:projects(name), requester:profiles!sics_requester_id_fkey(full_name, email)${financeEmbed}${nodeEmbed}`,
      // Total de la vista (con todos los filtros) para armar el paginado.
      { count: "exact" }
    )
    .order(sortColumn === "final_amount" ? "finance(final_amount)" : sortColumn, {
      ascending: sortDir === "asc",
      nullsFirst: false,
    })
    // Desempate fijo: sin él, con valores repetidos (estado, área, fechas vacías) una SIC podría repetirse o faltar entre páginas.
    .order("id", { ascending: true });

  // Con texto en el buscador se mira todo (activas + historial): sirve para detectar pedidos repetidos ya cerrados.
  if (!searchQuery) {
    query = showHistory ? query.in("status", HISTORY_STATUSES) : query.not("status", "in", `(${HISTORY_STATUSES.join(",")})`);
  }
  if (showPending && pendingStatuses.length > 0) {
    query = applyPendingFilter(query, role, profile.id, profile.plant_id ?? null);
  }
  if (showMine) {
    query = query.eq("requester_id", profile.id);
  }
  if (projectFilter === PROJECT_TALLER) query = query.is("project_id", null);
  else if (projectFilter) query = query.eq("project_id", projectFilter);
  if (itemFilter) query = query.contains("project_node.path", [itemFilter]);
  if (showPendingCerts) {
    query = query.in("id", certSicIds.length > 0 ? certSicIds : ["00000000-0000-0000-0000-000000000000"]);
  }
  if (searchQuery) {
    const safeQuery = searchQuery.replace(/[,()%_]/g, " ").trim();
    if (safeQuery) {
      // También busca dentro de los artículos, para detectar pedidos repetidos (ej. "rodamiento 6205").
      const { data: itemHits } = await supabase
        .from("sic_items")
        .select("sic_id")
        .ilike("description", `%${safeQuery}%`)
        .limit(200);
      const itemSicIds = Array.from(new Set((itemHits ?? []).map((r) => r.sic_id)));
      const itemClause = itemSicIds.length > 0 ? `,id.in.(${itemSicIds.join(",")})` : "";
      query = query.or(`code.ilike.%${safeQuery}%,subject.ilike.%${safeQuery}%${itemClause}`);
    }
  }

  const [{ data: sics, error, count: viewCount }, { count: totalCount }, pendingCount, { count: closedCount }, { count: historyCount }, { data: projects }] =
    await Promise.all([
      query.range(rangeFrom, rangeFrom + PAGE_SIZE - 1),
      supabase.from("sics").select("*", { count: "exact", head: true }),
      getPendingSicsCount(supabase, role, profile.id, profile.plant_id ?? null),
      supabase.from("sics").select("*", { count: "exact", head: true }).eq("status", "cerrada"),
      supabase.from("sics").select("*", { count: "exact", head: true }).in("status", HISTORY_STATUSES),
      supabase.from("projects").select("id, name").eq("active", true).order("name"),
    ]);
  // Página fuera de rango (link viejo o la vista se achicó): PostgREST responde PGRST103; se vuelve a la página 1.
  if (error?.code === "PGRST103" && page > 1) redirect(pageHref(searchParams, 1));
  const activeCount = Math.max(0, (totalCount ?? 0) - (historyCount ?? 0));

  // Links del Tablero: las pestañas conservan búsqueda y orden; las píldoras solo la pestaña (vista).
  const dashHref = (params: { vista?: string; filter?: string; keep?: boolean }) => {
    const sp = new URLSearchParams();
    if (params.vista) sp.set("vista", params.vista);
    if (params.filter) sp.set("filter", params.filter);
    if (params.keep) {
      for (const key of ["q", "sort", "dir", "proyecto", "item"] as const) {
        if (searchParams[key]) sp.set(key, searchParams[key]!);
      }
    }
    const qs = sp.toString();
    return qs ? `/dashboard?${qs}` : "/dashboard";
  };
  const vista = showHistory ? "historial" : undefined;

  const pendingLabel = pendingCount === 1 ? "solicitud espera" : "solicitudes esperan";

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Tablero"
        description={`${totalCount ?? 0} ${totalCount === 1 ? "solicitud" : "solicitudes"} en total · ${closedCount ?? 0} ${closedCount === 1 ? "cerrada" : "cerradas"}`}
        actions={
          CAN_CREATE_SIC.includes(role) && (
            <Link href="/sic/nueva" className={buttonClass()}>
              <IconPlusCircle className="h-4 w-4" />
              Nueva SIC
            </Link>
          )
        }
        tabs={
          <nav aria-label="Solicitudes" className={tabListClass + " border-b-0"}>
            <ListTab
              href={dashHref({ filter: showMine ? "mias" : searchParams.filter, keep: true })}
              active={!showHistory}
              label="SIC activas"
              count={activeCount}
            />
            <ListTab
              href={dashHref({ vista: "historial", filter: showMine ? "mias" : undefined, keep: true })}
              active={showHistory}
              label="Historial de SIC"
              count={historyCount ?? 0}
            />
          </nav>
        }
      />

      {/* Lo primero que se lee: cuántas esperan una acción tuya (el mismo conteo de "Pendientes de mi acción"). */}
      {pendingCount > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-300 bg-attention-soft px-4 py-1.5">
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-attention" />
          <p className={`min-w-0 flex-1 text-[13px] text-attention-strong ${numClass}`}>
            <span className="font-semibold">
              {pendingCount} {pendingLabel} tu acción.
            </span>
          </p>
          {!showPending && (
            <Link href={dashHref({ filter: "mia" })} className={buttonClass({ variant: "link" })}>
              Ver pendientes
            </Link>
          )}
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-card">
        {/* Filtros en una sola fila: píldoras a la izquierda, buscador y orden a la derecha (bajan solos si no entran). */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5">
          <div className="flex flex-wrap gap-1.5">
            <FilterTab
              href={dashHref({ vista })}
              active={!showPending && !showPendingCerts && !showMine}
              label={isAreaRole ? "Mi área" : "Todas"}
            />
            {canHaveOwn && <FilterTab href={dashHref({ vista, filter: "mias" })} active={showMine} label="Mis solicitudes" />}
            {role !== "admin" && !showHistory && (
              <FilterTab
                href={dashHref({ filter: "mia" })}
                active={showPending}
                label="Pendientes de mi acción"
                dot={pendingCount > 0}
              />
            )}
            {canSeeCerts && !showHistory && (
              <FilterTab
                href={dashHref({ filter: "certificados" })}
                active={showPendingCerts}
                label="Certificados pendientes"
                dot={certSicIds.length > 0}
              />
            )}
          </div>

          <Suspense
            fallback={
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2" aria-hidden="true">
                <Skeleton className="h-8 min-w-[16rem] flex-1 rounded-lg" />
                <Skeleton className="h-8 w-52 rounded-lg" />
                <Skeleton className="h-8 w-9 rounded-lg" />
              </div>
            }
          >
            <DashboardControls
              defaultQuery={searchQuery}
              sort={sortColumn}
              dir={sortDir}
              role={role}
              projects={projects ?? []}
              projectId={projectFilter}
              itemId={itemFilter}
            />
          </Suspense>
        </div>

        {error && <p role="alert" className="animate-shake px-4 pt-3 text-sm text-red-600">{error.message}</p>}

        {searchQuery && (
          <p className="border-b border-slate-200 px-4 py-2 text-[13px] text-slate-500">Buscando en SIC activas e historial.</p>
        )}
        {/* key por página: la selección para exportar a Excel se limpia al cambiar de página. */}
        <SicsList
          key={page}
          sics={(sics ?? []) as unknown as SicRow[]}
          role={role}
          plantId={profile.plant_id ?? null}
          canSeeAllSics={hasModule(profile, "ver-todas-sic")}
        />
        <div className="px-4">
          <Pagination page={page} pageSize={PAGE_SIZE} total={viewCount ?? 0} hrefFor={(p) => pageHref(searchParams, p)} />
        </div>
      </section>
    </div>
  );
}

function ListTab({ href, active, label, count }: { href: string; active: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      scroll={false}
      className={tabClass(active)}
    >
      {label}
      <span className={tabCountClass}>{count}</span>
    </Link>
  );
}

function FilterTab({
  href,
  active,
  label,
  dot,
}: {
  href: string;
  active: boolean;
  label: string;
  dot?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={segmentClass(active)}
    >
      {label}
      {dot && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-attention" />}
    </Link>
  );
}
