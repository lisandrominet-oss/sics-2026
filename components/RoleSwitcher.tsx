"use client";

import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { notify } from "@/lib/notify";
import { IMPERSONATABLE_ROLES, ROLE_LABELS, type UserRole } from "@/lib/constants";

export default function RoleSwitcher({
  userId,
  actingAsRole,
  compact = false,
}: {
  userId: string;
  actingAsRole: UserRole | null;
  /** Versión para la barra superior: ancho según el texto y 36 px de alto. */
  compact?: boolean;
}) {
  const router = useRouter();

  async function handleChange(value: string) {
    const supabase = createClient();
    await supabase
      .from("profiles")
      .update({ acting_as_role: value === "admin" ? null : (value as UserRole) })
      .eq("id", userId);
    notify.info(value === "admin" ? "Volviste a la vista de Administrador" : `Ahora ves el sistema como ${ROLE_LABELS[value as UserRole]}`);
    router.refresh();
  }

  return (
    <select
      value={actingAsRole ?? "admin"}
      onChange={(e) => handleChange(e.target.value)}
      title="Modo de prueba: actuar como otro rol"
      className={
        compact
          ? "h-9 rounded-lg border border-amber-300 bg-attention-soft px-2.5 text-xs font-medium text-attention-strong"
          : "w-full rounded-lg border border-amber-300 bg-attention-soft px-2.5 py-1.5 text-xs font-medium text-attention-strong"
      }
    >
      <option value="admin">Ver como: Administrador</option>
      {IMPERSONATABLE_ROLES.map((r) => (
        <option key={r} value={r}>
          Ver como: {ROLE_LABELS[r]}
        </option>
      ))}
    </select>
  );
}
