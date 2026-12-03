import Link from "next/link";
import { tabClass, tabListClass } from "@/lib/ui";

const TABS = [
  { key: "calendario", href: "/roster", label: "Calendario" },
  { key: "asignaciones", href: "/roster/asignaciones", label: "Asignaciones" },
  { key: "horas", href: "/roster/horas", label: "Horas" },
  { key: "configuracion", href: "/roster/configuracion", label: "Configuración" },
] as const;

export type RosterTabKey = (typeof TABS)[number]["key"];

// Pestañas del módulo Roster (mismo estilo que las de Contratos).
export default function RosterTabs({ active }: { active: RosterTabKey }) {
  return (
    <nav aria-label="Roster" className={`${tabListClass} border-b-0`}>
      {TABS.map((t) => (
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
