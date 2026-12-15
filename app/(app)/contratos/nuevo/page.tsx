import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import PageHeader from "@/components/ui/PageHeader";
import ContractForm from "@/components/ContractForm";
import { hasModule } from "@/lib/modules";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function NuevoContratoPage() {
  const profile = await getCurrentProfile();
  if (!profile || !profile.role) redirect("/login");
  if (!hasModule(profile, "contratos")) redirect("/dashboard");

  const supabase = createClient();

  const [{ data: providers }, { data: plants }, { data: projects }] = await Promise.all([
    supabase.from("providers").select("id, name").eq("active", true).order("name"),
    supabase.from("plants").select("id, name, prefix").eq("active", true).order("name"),
    supabase.from("projects").select("id, name").eq("active", true).order("name"),
  ]);

  return (
    <div>
      <PageHeader
        eyebrow="Compras"
        title="Nuevo contrato"
      />
      <div className="mt-6">
        <ContractForm
          providers={providers ?? []}
          plants={plants ?? []}
          projects={projects ?? []}
          canAddProviders={hasModule(profile, "proveedores")}
          currentUserId={profile.id}
        />
      </div>
    </div>
  );
}
