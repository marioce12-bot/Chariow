"use client";

import { MissingFieldsHint } from "./MissingFieldsHint";
import { localizeSystemMessage } from "@/lib/i18n/system-messages";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { wizardStateForProductSelection, type ChariowProductLite, type WizardState } from "./types";
import { useI18n } from "@/lib/i18n/i18n";

interface StepProps {
  state: WizardState;
  patch: (p: Partial<WizardState>) => void;
  onNext: () => void;
}

type ChariowStore = { id: string; store_name: string | null; platform: string; connection_status: string | null };

/**
 * Étape 1/5 — Récupère les produits de la boutique Chariow connectée
 * via GET /api/analytics?store_id=... (route déjà existante).
 */
export function Step1Product({ state, patch, onNext }: StepProps) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const [products, setProducts] = useState<ChariowProductLite[]>([]);
  const [productsStoreId, setProductsStoreId] = useState<string | null>(null);
  const [stores, setStores] = useState<ChariowStore[]>([]);
  const [storesLoading, setStoresLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function loadStores() {
      setStoresLoading(true);
      try {
        const response = await fetch("/api/stores", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data?.error || (en ? "Unable to load stores" : t("wizardExtra.error.stores")));
        const connected = (Array.isArray(data?.stores) ? data.stores : []).filter((store: ChariowStore) => store.platform === "chariow" && store.connection_status === "connected");
        if (!cancelled) {
          setStores(connected);
          if (!connected.some((store: ChariowStore) => store.id === state.storeId)) {
            patch({ storeId: connected[0]?.id ?? null, product: null, destinationUrl: "" });
          }
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : t("wizardExtra.error.unknown"));
      } finally {
        if (!cancelled) setStoresLoading(false);
      }
    }
    void loadStores();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const url = state.storeId
          ? `/api/analytics?store_id=${encodeURIComponent(state.storeId)}`
          : "/api/analytics";
        const res = await fetch(url, reloadKey > 0 ? { cache: "no-store", headers: { "x-vendeo-refresh": "1" } } : undefined);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || (en ? "Unable to load products" : t("wizardExtra.error.products")));
        if (!cancelled) {
          setProducts(data?.snapshot?.products ?? []);
          setProductsStoreId(state.storeId);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : t("wizardExtra.error.unknown"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [state.storeId, reloadKey]);

  const catalogReady = productsStoreId === state.storeId;
  const filtered = (catalogReady ? products : []).filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));
  const selectedProductAvailable = Boolean(catalogReady && state.product?.id && products.some((product) => product.id === state.product?.id));

  // Les campagnes existantes ne contiennent qu’un ID et un nom rudimentaire.
  // Réhydrate l’objet depuis le catalogue; si l’ID n’existe plus dans cette
  // boutique, efface-le pour empêcher la création d’un brouillon invalide.
  useEffect(() => {
    if (!catalogReady || !state.product) return;
    const catalogProduct = products.find((product) => product.id === state.product?.id);
    if (!catalogProduct) {
      patch({ product: null });
      return;
    }
    const next = wizardStateForProductSelection(state, catalogProduct);
    if (next.product !== state.product || next.destinationUrl !== state.destinationUrl) {
      patch({ product: next.product, destinationUrl: next.destinationUrl });
    }
  }, [catalogReady, products, state.destinationUrl, state.product?.id]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500">
        {t("wizardExtra.product.description")}
      </p>

      <div>
        <label htmlFor="campaign-store" className="mb-1.5 block text-sm font-semibold text-gray-700">
          {t("wizardExtra.product.store")}
        </label>
        <select
          id="campaign-store"
          value={state.storeId ?? ""}
          disabled={storesLoading || stores.length === 0}
          onChange={(event) => patch({ storeId: event.target.value, product: null, destinationUrl: "" })}
          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 disabled:opacity-60"
        >
          {stores.length === 0 && <option value="">{storesLoading ? (en ? "Loading stores…" : "Chargement des boutiques…") : (en ? "No connected store" : "Aucune boutique connectée")}</option>}
          {stores.map((store) => <option key={store.id} value={store.id}>{store.store_name || (en ? "Chariow store" : "Boutique Chariow")}</option>)}
        </select>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-300" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("wizardExtra.product.search")}
          className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm"
        />
      </div>

      <button type="button" onClick={() => setReloadKey((key) => key + 1)} disabled={loading} className="text-xs font-semibold text-[#4F46E5] disabled:opacity-50">
        {en ? "Refresh products from Chariow" : "Actualiser les produits depuis Chariow"}
      </button>
      {loading && <p className="text-sm text-gray-400">{t("wizardExtra.product.loading")}</p>}
      {error && <p className="text-sm text-[#991B1B]">{localizeSystemMessage(error, locale)}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {filtered.map((product) => {
          const selected = state.product?.id === product.id;
          return (
            <button
              key={product.id}
              disabled={!catalogReady || loading}
              onClick={() => {
                const next = wizardStateForProductSelection(state, product);
                patch(next);
              }}
              className={`rounded-xl border p-2 text-left transition ${
                selected ? "border-[#6366F1] ring-2 ring-[#6366F1]/30" : "border-gray-100"
              }`}
            >
              <div className="aspect-square w-full overflow-hidden rounded-lg bg-gray-50">
                {product.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={product.image} alt={product.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-gray-300">
                    {t("wizardExtra.product.noImage")}
                  </div>
                )}
              </div>
              <p className="mt-1.5 truncate text-xs font-semibold text-gray-900">{product.name}</p>
              {product.price != null && (
                <p className="text-xs text-gray-400">
                  {product.price} {product.currency ?? "XOF"}
                </p>
              )}
            </button>
          );
        })}
      </div>

      {!loading && filtered.length === 0 && !error && (
        <p className="text-sm text-gray-400">{t("wizardExtra.product.empty")}</p>
      )}

      <div className="sticky bottom-0 -mx-5 mt-4 border-t border-gray-100 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {!selectedProductAvailable && !loading ? <MissingFieldsHint missing={[state.product?.id ? (en ? "the selected product is no longer in the list, choose another one" : "le produit sélectionné n’est plus dans la liste, choisis-en un autre") : (en ? "choose a product" : "choisir un produit")]} en={en} className="mb-2" /> : null}
        <div className="flex justify-end">
        <button
          disabled={!selectedProductAvailable}
          onClick={onNext}
          className="rounded-lg bg-[#6366F1] px-5 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {t("wizardExtra.product.continue")}
        </button>
        </div>
      </div>
    </div>
  );
}
