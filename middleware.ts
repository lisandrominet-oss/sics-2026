import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { hasModule, moduleForPath } from "@/lib/modules";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";

const PUBLIC_PATHS = ["/login", "/auth/callback"];

// Si Supabase no responde (caída, reinicio, mantenimiento), supabase-js reintenta
// el refresco del token con espera creciente y el middleware supera el límite de
// Vercel (504 MIDDLEWARE_INVOCATION_TIMEOUT, pasó el 14/12/2026). Con este tope
// cortamos antes y mostramos una página propia que no depende de Supabase.
const OUTAGE_PATH = "/fuera-de-servicio";
const SUPABASE_TIMEOUT_MS = 8000;

class SupabaseTimeout extends Error {}

function withTimeout<T>(promise: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SupabaseTimeout()), SUPABASE_TIMEOUT_MS);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

/** Status 0 (sin respuesta) o 5xx: el servicio está caído, no es un problema de la sesión. */
function isOutageStatus(status: number | undefined) {
  return !status || status >= 500;
}

function outageResponse(request: NextRequest) {
  // Sin tocar cookies: una caída no debe cerrarle la sesión a nadie.
  return NextResponse.rewrite(new URL(OUTAGE_PATH, request.url), {
    status: 503,
    headers: { "Retry-After": "60", "Cache-Control": "no-store" },
  });
}

// Cierre de sesión por inactividad: se guarda la marca de tiempo de la última
// actividad en una cookie no-httpOnly (la actualiza también InactivityGuard en
// el cliente ante mouse/teclado) y acá se valida en cada request.
const INACTIVITY_COOKIE = "sc_last_activity";
const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;

export async function middleware(request: NextRequest) {
  // La página de caída se sirve sin consultar Supabase.
  if (request.nextUrl.pathname === OUTAGE_PATH) return NextResponse.next();

  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  let user: Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"];
  try {
    const { data, error } = await withTimeout(supabase.auth.getUser());
    if (error && (isAuthRetryableFetchError(error) || isOutageStatus(error.status))) {
      return outageResponse(request);
    }
    user = data.user;
  } catch {
    return outageResponse(request);
  }
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path.startsWith(p));

  if (user && !isPublic) {
    const lastActivityRaw = request.cookies.get(INACTIVITY_COOKIE)?.value;
    const lastActivity = lastActivityRaw ? Number(lastActivityRaw) : null;
    const inactiveTooLong =
      !!lastActivity && !Number.isNaN(lastActivity) && Date.now() - lastActivity > INACTIVITY_LIMIT_MS;

    if (inactiveTooLong) {
      await supabase.auth.signOut();
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("motivo", "inactividad");
      const redirectResponse = NextResponse.redirect(url);
      response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
      redirectResponse.cookies.delete(INACTIVITY_COOKIE);
      return redirectResponse;
    }

    response.cookies.set(INACTIVITY_COOKIE, String(Date.now()), {
      path: "/",
      maxAge: INACTIVITY_LIMIT_MS / 1000,
      sameSite: "lax",
    });
  }

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  let profile: Database["public"]["Tables"]["profiles"]["Row"] | null = null;

  if (user) {
    try {
      const { data, error, status } = await withTimeout(
        supabase.from("profiles").select("*").eq("id", user.id).maybeSingle()
      );
      if (error && isOutageStatus(status)) return outageResponse(request);
      profile = data;
    } catch {
      return outageResponse(request);
    }

    const hasRole = !!profile?.role && profile.active;

    if (!hasRole && path !== "/pendiente" && !isPublic) {
      const url = request.nextUrl.clone();
      url.pathname = "/pendiente";
      return NextResponse.redirect(url);
    }

    if (hasRole && (path === "/login" || path === "/pendiente")) {
      const url = request.nextUrl.clone();
      url.pathname = "/inicio";
      return NextResponse.redirect(url);
    }

    // Cuenta el rol efectivo: un admin "viendo como" otro rol no accede a /admin.
    const effectiveRole = profile?.role === "admin" && profile.acting_as_role ? profile.acting_as_role : profile?.role;
    if (hasRole && path.startsWith("/admin") && effectiveRole !== "admin") {
      const url = request.nextUrl.clone();
      url.pathname = "/inicio";
      return NextResponse.redirect(url);
    }

    // Módulos habilitados por usuario (rol + ajustes). Las páginas lo vuelven a validar y la base manda.
    const requiredModule = moduleForPath(path);
    if (hasRole && profile && requiredModule && !hasModule(profile, requiredModule)) {
      const url = request.nextUrl.clone();
      url.pathname = "/inicio";
      return NextResponse.redirect(url);
    }
  }

  // Reenviamos el perfil ya validado al Server Component vía header, para que
  // getCurrentProfile() no tenga que repetir la validación de sesión + consulta
  // por cada navegación (esa duplicación era la causa principal de la lentitud).
  if (profile) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-profile", encodeURIComponent(JSON.stringify(profile)));
    const headeredResponse = NextResponse.next({ request: { headers: requestHeaders } });
    response.cookies.getAll().forEach((cookie) => headeredResponse.cookies.set(cookie));
    return headeredResponse;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
