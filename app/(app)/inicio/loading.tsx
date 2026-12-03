import LoadingFrame from "@/components/ui/LoadingFrame";
import { Skeleton } from "@/components/ui/Skeleton";
import { cardClass } from "@/components/ui/Card";

// Misma estructura que el Inicio: banda azul suave, resumen apoyado encima y tres indicadores.
export default function Loading() {
  return (
    <LoadingFrame>
      <div className="hero-band -mt-6 pb-20 pt-6 sm:pb-24">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="mt-2 h-7 w-56" />
        <Skeleton className="mt-2 h-3 w-32" />
      </div>
      <div className={cardClass({ padding: "none", className: "relative -mt-14 sm:-mt-16" })}>
        <div className="border-b border-slate-200 px-5 pb-3 pt-4">
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="grid grid-cols-2 gap-6 p-6 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center">
              <Skeleton className="h-10 w-14" />
              <Skeleton className="mt-3 h-3 w-24" />
            </div>
          ))}
        </div>
      </div>
      <Skeleton className="mb-3 mt-8 h-5 w-32" />
      <div className="grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className={cardClass()}>
            <Skeleton className="h-4 w-36" />
            <Skeleton className="mt-5 h-48 w-full" />
          </div>
        ))}
      </div>
    </LoadingFrame>
  );
}
