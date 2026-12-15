"use client";

// Alta de proveedor: la usan la página de Proveedores y la ventanita "Agregar proveedor" de los selectores
// (adjudicación, emitir OC, contrato nuevo). Escribe directo en `providers` (lo permite la RLS a quien tiene
// el módulo Proveedores).

import { useEffect, useMemo, useState } from "react";
import { inputClass, labelClass } from "@/lib/ui";
import { cn } from "@/lib/cn";
import { normalizeText } from "@/lib/normalize";
import { createClient } from "@/lib/supabase/client";
import { notify } from "@/lib/notify";
import Button from "@/components/ui/Button";
import { cardClass } from "@/components/ui/Card";
import ProviderCategoryPicker from "@/components/ProviderCategoryPicker";
import type { Database } from "@/lib/database.types";

type Provider = Database["public"]["Tables"]["providers"]["Row"];
export type ProviderCategory = { id: string; name: string; active: boolean };

export default function ProviderForm({
  categories: givenCategories,
  currentUserId,
  existingNames = [],
  initialName = "",
  initialCurrentAccount = false,
  bare = false,
  onCategoryCreated,
  onCreated,
  onCancel,
}: {
  // Sin categorías, las carga el formulario (desde la ventanita de un selector).
  categories?: ProviderCategory[];
  currentUserId: string;
  // Para avisar si la razón social ya existe (no bloquea: puede ser otra sucursal o un nombre parecido).
  existingNames?: string[];
  initialName?: string;
  initialCurrentAccount?: boolean;
  // Sin tarjeta ni título: dentro de una ventanita.
  bare?: boolean;
  onCategoryCreated?: (category: ProviderCategory) => void;
  onCreated: (provider: Provider) => void;
  onCancel?: () => void;
}) {
  const [loadedCategories, setLoadedCategories] = useState<ProviderCategory[]>(
    [],
  );
  const categories = givenCategories ?? loadedCategories;
  const [name, setName] = useState(initialName);
  const [contactName, setContactName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [taxId, setTaxId] = useState("");
  const [taxStatus, setTaxStatus] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [hasCurrentAccount, setHasCurrentAccount] = useState(
    initialCurrentAccount,
  );
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (givenCategories) return;
    let cancelled = false;
    createClient()
      .from("provider_categories")
      .select("id, name, active")
      .order("name")
      .then(({ data }) => {
        if (!cancelled) setLoadedCategories(data ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [givenCategories]);

  const duplicate = useMemo(() => {
    const key = normalizeText(name);
    return key
      ? existingNames.find((n) => normalizeText(n) === key)
      : undefined;
  }, [name, existingNames]);

  function toggleCategory(id: string) {
    setSelectedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Dentro de otra ventanita con formulario, el envío no debe llegar al de afuera.
    e.stopPropagation();
    setLoading(true);
    setError(null);
    const supabase = createClient();

    const { data: provider, error: insertError } = await supabase
      .from("providers")
      .insert({
        name: name.trim(),
        contact_name: contactName.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        tax_id: taxId.trim() || null,
        tax_status: taxStatus.trim() || null,
        payment_terms: paymentTerms.trim() || null,
        favorite,
        has_current_account: hasCurrentAccount,
        created_by: currentUserId,
      })
      .select()
      .single();

    if (insertError || !provider) {
      setLoading(false);
      setError(insertError?.message ?? "No se pudo crear el proveedor");
      return;
    }

    if (selectedCategoryIds.length > 0) {
      const { error: linkError } = await supabase
        .from("provider_category_links")
        .insert(
          selectedCategoryIds.map((category_id) => ({
            provider_id: provider.id,
            category_id,
          })),
        );
      // El proveedor ya quedó creado: se avisa y se sigue (los rubros se cargan después en Proveedores).
      if (linkError)
        notify.warning(
          "Proveedor creado sin rubros",
          "No se pudieron guardar las categorías: cargalas desde Proveedores.",
        );
    }

    setLoading(false);
    onCreated(provider);
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={
        bare ? "mt-4 space-y-3" : cardClass({ className: "space-y-3" })
      }
    >
      {!bare && (
        <h2 className="text-sm font-semibold text-slate-900">
          Nuevo proveedor
        </h2>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={labelClass}>Nombre / Razón social</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className={inputClass}
          />
          {duplicate && (
            <p className="mt-1 text-xs text-attention-strong">
              Ya existe «{duplicate}».
            </p>
          )}
        </div>
        <div>
          <label className={labelClass}>Contacto</label>
          <input
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            placeholder="Nombre de quien atiende"
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Mail</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Teléfono</label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>CUIT</label>
          <input
            value={taxId}
            onChange={(e) => setTaxId(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Condición ante IVA</label>
          <input
            value={taxStatus}
            onChange={(e) => setTaxStatus(e.target.value)}
            placeholder="Ej: Responsable Inscripto"
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Forma de pago</label>
          <input
            value={paymentTerms}
            onChange={(e) => setPaymentTerms(e.target.value)}
            placeholder="Ej: Cta. cte. 30 días, Contado"
            className={inputClass}
          />
        </div>
      </div>

      <ProviderCategoryPicker
        categories={categories}
        selected={selectedCategoryIds}
        onToggle={toggleCategory}
        onCategoryCreated={(c) => {
          if (givenCategories) onCategoryCreated?.(c);
          else setLoadedCategories((prev) => [...prev, c]);
          setSelectedCategoryIds((prev) => [...prev, c.id]);
        }}
      />

      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={favorite}
          onChange={(e) => setFavorite(e.target.checked)}
        />
        Marcar como proveedor favorito
      </label>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={hasCurrentAccount}
          onChange={(e) => setHasCurrentAccount(e.target.checked)}
        />
        Tiene cuenta corriente (compras habituales, factura mensual)
      </label>

      {error && (
        <p role="alert" className="animate-shake text-sm text-red-600">
          {error}
        </p>
      )}
      <div
        className={cn(
          "flex items-center gap-2",
          bare && "justify-end border-t border-slate-100 pt-3",
        )}
      >
        {onCancel && (
          <Button variant="ghost" onClick={onCancel} disabled={loading}>
            Cancelar
          </Button>
        )}
        <Button type="submit" loading={loading}>
          {loading ? "Guardando…" : "Guardar proveedor"}
        </Button>
      </div>
    </form>
  );
}
