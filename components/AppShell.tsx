"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import SignOutButton from "@/components/SignOutButton";
import RoleSwitcher from "@/components/RoleSwitcher";
import NotificationsBell from "@/components/NotificationsBell";
import InactivityGuard from "@/components/InactivityGuard";
import UserAvatar from "@/components/UserAvatar";
import {
  IconBadge,
  IconBarChart,
  IconBuilding,
  IconChevronDown,
  IconFileText,
  IconFolder,
  IconGrid,
  IconHome,
  IconMenu,
  IconPackage,
  IconPlusCircle,
  IconReceipt,
  IconSearch,
  IconSettings,
  IconTruck,
  IconUsers,
  IconCalendar,
  IconLayers,
  IconX,
} from "@/components/icons";
import { CAN_CREATE_SIC, ROLE_LABELS, type UserRole } from "@/lib/constants";
import type { ModuleKey } from "@/lib/modules";
import { cn } from "@/lib/cn";

// Marco Fiori: barra superior blanca fija (48 px) + menú lateral plegable + área de trabajo sobre el fondo `canvas`.
// Cada página arranca con su PageHeader (banda blanca) y debajo sus tarjetas. Esto NO es control de acceso:
// las condiciones del menú solo ocultan enlaces; cada página y las RPC/RLS siguen validando.

const COLLAPSE_KEY = "sc_nav_collapsed";

function NavLink({ href, label, icon, collapsed }: { href: string; label: string; icon: React.ReactNode; collapsed: boolean }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href));

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        "group relative flex h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors duration-base lg:h-9",
        collapsed && "lg:justify-center lg:px-0",
        active
          ? "bg-primary-soft font-semibold text-primary"
          : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
      )}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-primary" />}
      <span className="shrink-0">{icon}</span>
      <span className={cn("truncate", collapsed && "lg:sr-only")}>{label}</span>
    </Link>
  );
}

function NavGroup({ title, collapsed }: { title: string; collapsed: boolean }) {
  return collapsed ? (
    <div aria-hidden="true" className="!mt-3 hidden border-t border-slate-200 pt-1 lg:block" />
  ) : (
    <p className="!mt-5 px-2.5 pb-1 text-xs font-medium text-slate-500">{title}</p>
  );
}

/** Búsqueda de la barra superior: busca SIC en el Tablero (mismo filtro `q` que la búsqueda del Tablero). */
function ShellSearch({ onDone, autoFocus }: { onDone?: () => void; autoFocus?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(pathname === "/dashboard" ? params.get("q") ?? "" : "");

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const term = q.trim();
        router.push(term ? `/dashboard?q=${encodeURIComponent(term)}` : "/dashboard");
        onDone?.();
      }}
      className="flex h-9 w-full items-center rounded-lg border border-slate-300 bg-slate-50 transition-colors focus-within:border-primary focus-within:bg-surface focus-within:ring-2 focus-within:ring-primary/20"
    >
      <IconSearch className="ml-3 h-4 w-4 shrink-0 text-slate-500" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus={autoFocus}
        aria-label="Buscar SIC por código, asunto o artículo"
        placeholder="Buscar SIC por código, asunto o artículo"
        className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus-visible:outline-none"
        style={{ backgroundColor: "transparent" }}
      />
    </form>
  );
}

/** Menú del avatar: nombre y rol, Preferencias y Cerrar sesión. */
function UserMenu({ userId, fullName, role }: { userId: string; fullName: string | null; role: UserRole }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${fullName ?? "Usuario"}: menú de usuario`}
        className="flex h-11 items-center gap-1.5 rounded-lg px-1.5 text-slate-600 transition-colors hover:bg-slate-100 lg:h-9"
      >
        <UserAvatar userId={userId} fullName={fullName} />
        <IconChevronDown className="hidden h-3.5 w-3.5 sm:block" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1.5 w-64 animate-slide-down rounded-xl border border-slate-200 bg-surface p-1.5 shadow-pop">
          <div className="border-b border-slate-200 px-2.5 pb-2.5 pt-1.5">
            <p className="truncate text-sm font-semibold text-slate-900">{fullName ?? "Usuario"}</p>
            <p className="truncate text-xs text-slate-500">{ROLE_LABELS[role]}</p>
          </div>
          <Link
            href="/preferencias"
            role="menuitem"
            className="mt-1 flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 text-sm text-slate-800 hover:bg-slate-100 sm:min-h-9"
          >
            <IconSettings className="h-4 w-4 text-slate-500" />
            Preferencias
          </Link>
          <div className="flex min-h-11 items-center rounded-lg px-2.5 hover:bg-slate-100 sm:min-h-9">
            <SignOutButton />
          </div>
        </div>
      )}
    </div>
  );
}

export default function AppShell({
  role,
  modules,
  showObras,
  realRole,
  userId,
  actingAsRole,
  fullName,
  children,
}: {
  role: UserRole;
  // Módulos habilitados para este usuario (rol + ajustes propios), ya resueltos por el servidor.
  modules: ModuleKey[];
  /** Ingeniería, admin, Gerencia y Compras (lo resuelve obras_access() en la base). */
  showObras: boolean;
  realRole: UserRole;
  userId: string;
  actingAsRole: UserRole | null;
  fullName: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const skipFocusRestoreRef = useRef(false);

  // Preferencia visual del menú plegado (solo escritorio); se lee después de montar para no desfasar la hidratación.
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      // sin almacenamiento: queda abierto
    }
  }, []);
  function toggleCollapsed() {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        // sin almacenamiento: vale solo para esta sesión
      }
      return !c;
    });
  }

  // Menú lateral en móvil (drawer): se cierra al navegar, con Escape y al pasar a escritorio.
  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => mq.matches && setMenuOpen(false);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const button = menuButtonRef.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Mientras el menú está abierto, lo de atrás no recibe foco ni toques de lector de pantalla.
    const behind = [headerRef.current, contentRef.current] as Array<(HTMLElement & { inert: boolean }) | null>;
    behind.forEach((el) => el && (el.inert = true));
    // Con un pequeño retraso: recién cuando arranca la transición el menú deja de ser `visibility: hidden` y acepta foco.
    const focusTimer = setTimeout(
      () => drawerRef.current?.querySelector<HTMLElement>("a[href], button")?.focus(),
      50
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      behind.forEach((el) => el && (el.inert = false));
      // Si se cerró por tocar un enlace, el foco no vuelve a la hamburguesa: la pantalla nueva empieza desde arriba.
      if (!skipFocusRestoreRef.current) button?.focus();
      skipFocusRestoreRef.current = false;
    };
  }, [menuOpen]);

  // En el drawer de celular el menú siempre va abierto (con textos).
  const c = collapsed;

  return (
    <div className="min-h-dvh bg-canvas">
      <InactivityGuard />

      {/* Barra superior (shell bar): blanca, fija, 48 px. */}
      <header
        ref={headerRef}
        className="sticky top-0 z-30 border-b border-slate-300 bg-surface pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] sm:pl-[max(0.75rem,env(safe-area-inset-left))] sm:pr-[max(0.75rem,env(safe-area-inset-right))]"
      >
        <div className="flex h-12 items-center gap-1 sm:gap-2">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menú"
            aria-expanded={menuOpen}
            aria-controls="menu-lateral"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          >
            <IconMenu />
          </button>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={c ? "Mostrar menú lateral" : "Achicar menú lateral"}
            aria-controls="menu-lateral"
            aria-expanded={!c}
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:flex"
          >
            <IconMenu />
          </button>
          <Link href="/inicio" aria-label="Servicios Industriales: ir al Inicio" className="flex h-11 shrink-0 items-center gap-2 rounded-lg px-1 lg:h-9">
            <img src="/brand/isotipo-color.svg" alt="" className="h-7 w-auto" />
            <span className="hidden text-[15px] font-semibold text-slate-900 sm:inline">Servicios Industriales</span>
          </Link>
          <span aria-hidden="true" className="mx-1 hidden h-5 border-l border-slate-300 md:block" />
          <span className="hidden text-sm text-slate-600 md:inline">Compras</span>

          <div className="hidden flex-1 justify-center px-4 md:flex">
            <div className="w-full max-w-xl">
              <Suspense fallback={null}>
                <ShellSearch />
              </Suspense>
            </div>
          </div>
          <div className="flex-1 md:hidden" />

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => setSearchOpen((s) => !s)}
              aria-label="Buscar SIC"
              aria-expanded={searchOpen}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 md:hidden"
            >
              <IconSearch className="h-5 w-5" />
            </button>
            {realRole === "admin" && (
              <div className="hidden lg:block">
                <RoleSwitcher userId={userId} actingAsRole={actingAsRole} compact />
              </div>
            )}
            <NotificationsBell userId={userId} variant="bar" />
            <UserMenu userId={userId} fullName={fullName} role={role} />
          </div>
        </div>
        {searchOpen && (
          <div className="animate-slide-down pb-2 md:hidden">
            <Suspense fallback={null}>
              <ShellSearch autoFocus onDone={() => setSearchOpen(false)} />
            </Suspense>
          </div>
        )}
      </header>

      <div
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
        className={cn(
          "fixed inset-0 z-40 bg-scrim/50 transition-opacity lg:hidden",
          menuOpen ? "opacity-100 duration-base" : "pointer-events-none opacity-0 duration-fast"
        )}
      />

      <div className="lg:flex">
        {/* Menú lateral (side navigation): drawer en celular, columna fija bajo la barra en escritorio. */}
        <aside
          id="menu-lateral"
          ref={drawerRef}
          aria-label="Menú principal"
          // Un toque en cualquier enlace del menú lo cierra, aunque sea la página actual.
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest("a")) return;
            skipFocusRestoreRef.current = true;
            setMenuOpen(false);
          }}
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto overscroll-contain border-r border-slate-200 bg-surface px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pt-[calc(0.75rem+env(safe-area-inset-top))] shadow-pop transition-[transform,visibility] ease-out-expo",
            menuOpen ? "visible translate-x-0 duration-base" : "invisible -translate-x-full duration-fast",
            "lg:visible lg:sticky lg:top-12 lg:z-20 lg:h-[calc(100dvh-3rem)] lg:max-w-none lg:shrink-0 lg:translate-x-0 lg:self-start lg:pb-3 lg:pt-3 lg:shadow-none lg:transition-[width] lg:duration-base",
            c ? "lg:w-16 lg:px-2" : "lg:w-60 lg:px-3"
          )}
        >
          <div className="flex items-center justify-between lg:hidden">
            <Link href="/inicio" className="flex items-center gap-2 px-1" aria-label="Servicios Industriales: ir al Inicio">
              <img src="/brand/isotipo-color.svg" alt="" className="h-7 w-auto" />
              <span className="text-[15px] font-semibold text-slate-900">Servicios Industriales</span>
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label="Cerrar menú"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <IconX />
            </button>
          </div>

          <nav className="mt-4 flex-1 space-y-0.5 lg:mt-0">
            <p className={cn("px-2.5 pb-1 text-xs font-medium text-slate-500", c && "lg:sr-only")}>Principal</p>
            <NavLink href="/inicio" label="Inicio" icon={<IconHome />} collapsed={c} />
            <NavLink href="/dashboard" label="SIC" icon={<IconGrid />} collapsed={c} />
            {CAN_CREATE_SIC.includes(role) && (
              <NavLink href="/sic/nueva" label="Nueva SIC" icon={<IconPlusCircle />} collapsed={c} />
            )}
            {showObras && <NavLink href="/obras" label="Obras" icon={<IconLayers />} collapsed={c} />}

            {(modules.includes("proveedores") || modules.includes("catalogo") || modules.includes("contratos")) && (
              <>
                <NavGroup title="Compras" collapsed={c} />
                {modules.includes("proveedores") && (
                  <NavLink href="/proveedores" label="Proveedores" icon={<IconTruck />} collapsed={c} />
                )}
                {modules.includes("catalogo") && (
                  <NavLink href="/catalogo" label="Catálogo" icon={<IconPackage />} collapsed={c} />
                )}
                {modules.includes("contratos") && (
                  <NavLink href="/contratos" label="Contratos" icon={<IconFileText />} collapsed={c} />
                )}
              </>
            )}

            {(modules.includes("personal") || modules.includes("roster") || modules.includes("remitos") || modules.includes("recursos-humanos") || modules.includes("logistica") || modules.includes("administracion")) && (
              <>
                <NavGroup title="Módulos" collapsed={c} />
                {modules.includes("personal") && (
                  <NavLink href="/personal" label="Personal" icon={<IconUsers />} collapsed={c} />
                )}
                {modules.includes("roster") && (
                  <NavLink href="/roster" label="Roster" icon={<IconCalendar />} collapsed={c} />
                )}
                {modules.includes("remitos") && (
                  <NavLink href="/remitos" label="Remitos" icon={<IconReceipt />} collapsed={c} />
                )}
                {modules.includes("recursos-humanos") && (
                  <NavLink href="/modulos/recursos-humanos" label="Recursos Humanos" icon={<IconBadge />} collapsed={c} />
                )}
                {modules.includes("logistica") && (
                  <NavLink href="/modulos/logistica" label="Logística" icon={<IconPackage />} collapsed={c} />
                )}
                {modules.includes("administracion") && (
                  <NavLink href="/modulos/administracion" label="Administración" icon={<IconBarChart />} collapsed={c} />
                )}
              </>
            )}

            {role === "gerencia" && (
              <>
                <NavGroup title="Sistema" collapsed={c} />
                <NavLink href="/usuarios" label="Usuarios" icon={<IconUsers />} collapsed={c} />
              </>
            )}

            {role === "admin" && (
              <>
                <NavGroup title="Sistema" collapsed={c} />
                <NavLink href="/admin/usuarios" label="Usuarios" icon={<IconUsers />} collapsed={c} />
                <NavLink href="/admin/plantas" label="Plantas" icon={<IconBuilding />} collapsed={c} />
                <NavLink href="/admin/proyectos" label="Proyectos" icon={<IconFolder />} collapsed={c} />
                <NavLink href="/admin/config" label="Configuración" icon={<IconSettings />} collapsed={c} />
              </>
            )}
          </nav>

          {/* Solo celular: "Ver como" y la sesión (en escritorio están en la barra superior). */}
          <div className="mt-5 space-y-3 border-t border-slate-200 pt-3 lg:hidden">
            {realRole === "admin" && <RoleSwitcher userId={userId} actingAsRole={actingAsRole} />}
            <Link href="/preferencias" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-slate-100">
              <UserAvatar userId={userId} fullName={fullName} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{fullName ?? "Usuario"}</p>
                <p className="truncate text-xs text-slate-500">{ROLE_LABELS[role]}</p>
              </div>
            </Link>
            <div className="px-2">
              <SignOutButton />
            </div>
          </div>
        </aside>

        {/* Área de trabajo sobre `canvas`: la cabecera de cada página (PageHeader) se extiende de borde a borde. */}
        <div ref={contentRef} className="min-w-0 flex-1">
          <main className="pb-[max(2rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-6 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))]">
            {/* Con `key` por ruta el fade de entrada se repite al cambiar de pantalla (el shell no se remonta). */}
            <div key={pathname} className="animate-page-in">
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
