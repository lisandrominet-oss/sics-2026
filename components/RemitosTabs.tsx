import Link from "next/link";
import { CAN, type RemitoRole } from "@/lib/remitos";
import { tabClass, tabListClass } from "@/lib/ui";

export type RemitosTabKey = "despachos" | "nuevo" | "items" | "calidad";

// Pestañas del módulo Remitos (mismo estilo que Roster); se muestran las que el rol interno puede usar.
export default function RemitosTabs({ active, role }: { active: RemitosTabKey | null; role: RemitoRole }) {
  const tabs = [
    { key: "despachos", href: "/remitos", label: "Despachos", show: true },
    { key: "nuevo", href: "/remitos/nuevo", label: "Nuevo despacho", show: CAN.armarDespachos(role) },
    { key: "items", href: "/remitos/items", label: "Ítems y Calidad", show: true },
    { key: "calidad", href: "/remitos/calidad", label: "Aprobar despachos", show: CAN.verAprobar(role) },
  ] as const;

  return (
    <nav aria-label="Remitos" className={`${tabListClass} border-b-0`}>
      {tabs
        .filter((t) => t.show)
        .map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === active ? "page" : undefined}
            className={tabClass(t.key === active)}
          >
            {t.label}
          </Link>
        ))}
    </nav>
  );
}
