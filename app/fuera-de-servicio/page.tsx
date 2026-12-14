"use client";

import Button from "@/components/ui/Button";
import { IconAlertTriangle } from "@/components/icons";
import { eyebrowClass } from "@/lib/ui";

// La muestra el middleware (con un rewrite y status 503) cuando Supabase no responde.
// No consulta Supabase: tiene que poder cargarse con la base caída.
export default function FueraDeServicio() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
      <div
        role="alert"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-surface p-8 text-center shadow-card"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <IconAlertTriangle />
        </div>
        <p className={`mt-4 ${eyebrowClass}`}>Servicio no disponible</p>
        <h1 className="mt-2 text-balance text-xl font-semibold tracking-tight text-slate-900">
          El sistema no responde en este momento
        </h1>
        <p className="mt-2 text-pretty text-sm text-slate-500">
          La base de datos está reiniciándose o en mantenimiento. Tus datos no se perdieron. Probá de nuevo en unos
          minutos; si sigue así, avisale al administrador.
        </p>
        <Button onClick={() => window.location.reload()} className="mt-6">
          Reintentar
        </Button>
      </div>
    </div>
  );
}
