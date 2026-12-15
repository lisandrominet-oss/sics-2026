"use client";

import { filterClass } from "@/lib/ui";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import EmptyState from "@/components/ui/EmptyState";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { notify, reportResult } from "@/lib/notify";
import ProviderForm from "@/components/ProviderForm";
import ProviderRow from "@/components/ProviderRow";
import type { Database } from "@/lib/database.types";

type Provider = Database["public"]["Tables"]["providers"]["Row"];
type Category = { id: string; name: string; active: boolean };
type CategoryLink = { provider_id: string; category_id: string };
type Comment = {
  id: string;
  provider_id: string;
  author_id: string | null;
  comment: string;
  created_at: string;
  author: { full_name: string | null } | null;
};
type ProviderFile = {
  id: string;
  provider_id: string;
  storage_path: string;
  file_name: string;
  created_at: string;
  url: string | null;
};

export default function ProvidersManager({
  categories: initialCategories,
  providers,
  categoryLinks,
  comments,
  files,
  currentUserId,
}: {
  categories: Category[];
  providers: Provider[];
  categoryLinks: CategoryLink[];
  comments: Comment[];
  files: ProviderFile[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [categories, setCategories] = useState(initialCategories);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showCategoriesManager, setShowCategoriesManager] = useState(false);

  function addCategoryToState(category: Category) {
    setCategories((prev) => [...prev, category]);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return providers
      .filter((p) => (showArchived ? true : p.active))
      .filter((p) => {
        if (!activeCategoryId) return true;
        return categoryLinks.some((l) => l.provider_id === p.id && l.category_id === activeCategoryId);
      })
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.contact_name ?? "").toLowerCase().includes(q) ||
          (p.email ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  }, [providers, categoryLinks, activeCategoryId, query, showArchived]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nombre, contacto o mail…"
            aria-label="Buscar proveedores"
            className={`w-full sm:w-64 ${filterClass}`}
          />
          <button
            type="button"
            onClick={() => setActiveCategoryId(null)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
              activeCategoryId === null
                ? "border-primary bg-primary-soft text-primary"
                : "border-slate-300 text-slate-600 hover:bg-slate-50"
            }`}
          >
            Todas
          </button>
          {categories
            .filter((c) => c.active)
            .map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveCategoryId(c.id)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                  activeCategoryId === c.id
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-slate-300 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {c.name}
              </button>
            ))}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setShowCategoriesManager((v) => !v)}>
            Categorías
          </Button>
          <Button onClick={() => setShowAddForm((v) => !v)}>
            {showAddForm ? "Cancelar" : "+ Agregar proveedor"}
          </Button>
        </div>
      </div>

      {showCategoriesManager && (
        <CategoriesManager categories={categories} onCategoryCreated={addCategoryToState} />
      )}

      {showAddForm && (
        <ProviderForm
          categories={categories}
          currentUserId={currentUserId}
          existingNames={providers.map((p) => p.name)}
          onCategoryCreated={addCategoryToState}
          onCreated={() => {
            setShowAddForm(false);
            notify.success("Proveedor agregado");
            router.refresh();
          }}
        />
      )}

      <label className="flex items-center gap-2 text-xs text-slate-500">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        Mostrar archivados
      </label>

      <Card padding="none" className="overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState title="No hay proveedores para mostrar" className="!border-0" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((p) => (
              <ProviderRow
                key={p.id}
                provider={p}
                categories={categories}
                categoryIds={categoryLinks.filter((l) => l.provider_id === p.id).map((l) => l.category_id)}
                comments={comments.filter((c) => c.provider_id === p.id)}
                files={files.filter((f) => f.provider_id === p.id)}
                currentUserId={currentUserId}
                onCategoryCreated={addCategoryToState}
              />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function CategoriesManager({
  categories,
  onCategoryCreated,
}: {
  categories: Category[];
  onCategoryCreated: (category: Category) => void;
}) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { data, error } = await supabase.from("provider_categories").insert({ name }).select().single();
    setLoading(false);
    if (error) {
      setError(error.message);
      return;
    }
    onCategoryCreated(data);
    setNewName("");
    notify.success("Categoría creada");
    router.refresh();
  }

  async function toggleActive(category: Category) {
    const supabase = createClient();
    const { error } = await supabase.from("provider_categories").update({ active: !category.active }).eq("id", category.id);
    reportResult(error, category.active ? "Categoría archivada" : "Categoría reactivada");
    router.refresh();
  }

  return (
    <Card>
      <h2 className="text-sm font-semibold text-slate-900">Categorías de proveedores</h2>
      <ul className="mt-3 divide-y divide-slate-100">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center justify-between py-2 text-sm">
            <span className={c.active ? "text-slate-700" : "text-slate-400"}>{c.name}</span>
            <Button variant="ghost" size="sm" onClick={() => toggleActive(c)}>
              {c.active ? "Desactivar" : "Activar"}
            </Button>
          </li>
        ))}
        {categories.length === 0 && <p className="py-2 text-sm text-slate-400">Sin categorías todavía.</p>}
      </ul>
      <form onSubmit={addCategory} className="mt-3 flex gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Nueva categoría"
          className={`w-full max-w-xs ${filterClass}`}
        />
        <Button type="submit" loading={loading} className="shrink-0">
          Agregar
        </Button>
      </form>
      {error && <p role="alert" className="animate-shake mt-1 text-xs text-red-600">{error}</p>}
    </Card>
  );
}
