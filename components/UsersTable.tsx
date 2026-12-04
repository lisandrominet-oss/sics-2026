"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { notify } from "@/lib/notify";
import Button from "@/components/ui/Button";
import UserModulesButton from "@/components/UserModulesButton";
import { inputCompactClass } from "@/lib/ui";
import { ROLE_LABELS, type UserRole } from "@/lib/constants";
import type { Database } from "@/lib/database.types";

type Profile = Database["public"]["Tables"]["profiles"]["Row"];
type Plant = { id: string; name: string; prefix: string };

const ROLES: UserRole[] = ["operativo", "area", "compras", "gerencia", "panol", "admin"];

export default function UsersTable({
  profiles,
  plants,
  currentUserId,
}: {
  profiles: Profile[];
  plants: Plant[];
  currentUserId: string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-surface shadow-card">
      <table className="tabla-fija-1 w-full min-w-[720px] text-left text-xs">
        <thead className="bg-slate-100 text-xs text-slate-600">
          <tr>
            <th className="h-8 px-4 font-medium">Usuario</th>
            <th className="h-8 px-4 font-medium">Rol</th>
            <th className="h-8 px-4 font-medium">Departamento</th>
            <th className="h-8 px-4 font-medium">Planta</th>
            <th className="h-8 px-4 font-medium">Activo</th>
            <th className="h-8 px-4 font-medium"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {profiles.map((p) => (
            <UserRow key={p.id} profile={p} plants={plants} isSelf={p.id === currentUserId} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserRow({
  profile,
  plants,
  isSelf,
}: {
  profile: Profile;
  plants: Plant[];
  isSelf: boolean;
}) {
  const router = useRouter();
  const [role, setRole] = useState<UserRole | "">(profile.role ?? "");
  const [department, setDepartment] = useState(profile.department ?? "");
  const [plantId, setPlantId] = useState(profile.plant_id ?? "");
  const [active, setActive] = useState(profile.active);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("profiles")
      .update({
        role: role || null,
        department: department || null,
        plant_id: plantId || null,
        active,
      })
      .eq("id", profile.id);
    setSaving(false);
    if (error) {
      notify.error("No se pudo guardar el usuario", error.message);
      return;
    }
    notify.success("Usuario actualizado");
    router.refresh();
  }

  return (
    <tr>
      <td className="px-4 py-1.5">
        <div className="min-w-[9rem] max-w-[11rem] [overflow-wrap:anywhere] sm:max-w-xs">
          <p className="font-medium text-slate-900">{profile.full_name || "-"}</p>
          <p className="text-xs text-slate-400" title={profile.email}>{profile.email}</p>
        </div>
      </td>
      <td className="px-4 py-1.5">
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as UserRole)}
          className={inputCompactClass}
        >
          <option value="">Sin rol</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </td>
      <td className="px-4 py-1.5">
        <input
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          placeholder="Ej: Mantenimiento"
          title={department}
          className={`w-44 ${inputCompactClass}`}
        />
      </td>
      <td className="px-4 py-1.5">
        <select
          value={plantId}
          onChange={(e) => setPlantId(e.target.value)}
          className={inputCompactClass}
        >
          <option value="">-</option>
          {plants.map((pl) => (
            <option key={pl.id} value={pl.id}>
              {pl.prefix}
            </option>
          ))}
        </select>
      </td>
      <td className="px-4 py-1.5">
        <input
          type="checkbox"
          checked={active}
          disabled={isSelf}
          onChange={(e) => setActive(e.target.checked)}
        />
      </td>
      <td className="px-4 py-1.5">
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={save} loading={saving}>
            Guardar
          </Button>
          <UserModulesButton
            profileId={profile.id}
            fullName={profile.full_name}
            role={profile.role}
            moduleOverrides={profile.module_overrides}
            disabledReason={
              profile.role === "admin"
                ? "Los administradores siempre tienen todos los módulos"
                : !profile.role
                  ? "Asignale un rol y guardá antes de elegir módulos"
                  : undefined
            }
          />
        </div>
      </td>
    </tr>
  );
}
