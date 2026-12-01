import { resolveChariowProductUrl } from "./product-urls";
import { decryptSecret } from "@/lib/crypto";
import { listChariowPages, requestChariowApi, type ChariowCoverage } from "./api-client";
import { isConfirmedChariowSaleStatus } from "./sales";
import type { ChariowNormalizedSnapshot, ChariowProduct, ChariowStoreSnapshot } from "./types";
import type { CollectionCoverage } from "./pagination";

export type ChariowRequestShared = { catalogue?: Promise<{ storeInfo: unknown; products: { data: unknown[]; coverage: ChariowCoverage } }> };

function collectionCoverage(coverage: ChariowCoverage, fetched: number): CollectionCoverage {
  return { complete: coverage.complete, fetched, pages: coverage.pages, reason: coverage.reason ?? null };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function safeAmount(value: unknown): unknown {
  const amount = record(value);
  if (!Object.keys(amount).length) return typeof value === "number" || typeof value === "string" ? value : undefined;
  return Object.fromEntries(["value", "formatted", "short", "currency"].filter((key) => amount[key] != null).map((key) => [key, amount[key]]));
}

/** Drop customer, buyer, address, payment and signed-invoice fields immediately at the REST boundary. */
function safeChariowSale(value: unknown): Record<string, unknown> {
  const sale = record(value);
  const product = record(sale.product);
  const productPricing = record(product.pricing);
  const pictures = record(product.pictures);
  const store = record(sale.store);
  const settlement = record(sale.settlement);
  const category = record(product.category);
  const tracking = record(sale.tracking);
  const safeProduct = {
    id: product.id,
    name: product.name,
    title: product.title,
    slug: product.slug,
    type: product.type,
    status: product.status,
    description: product.description,
    category: Object.keys(category).length ? { value: category.value, label: category.label } : undefined,
    pictures: { thumbnail: pictures.thumbnail, cover: pictures.cover },
    pricing: {
      current_price: safeAmount(productPricing.current_price),
      effective: safeAmount(productPricing.effective),
      price: safeAmount(productPricing.price),
    },
  };
  return {
    id: sale.id,
    status: sale.status,
    created_at: sale.created_at,
    completed_at: sale.completed_at,
    amount: safeAmount(sale.amount),
    original_amount: safeAmount(sale.original_amount),
    net_amount: safeAmount(sale.net_amount),
    settlement: {
      amount: safeAmount(settlement.amount),
      done_at: typeof settlement.done_at === "string" ? settlement.done_at : undefined,
    },
    currency: sale.currency,
    tracking: { event_id: tracking.event_id, currency: tracking.currency, value: tracking.value },
    product: safeProduct,
    store: { id: store.id, name: store.name, logo_url: store.logo_url, url: store.url },
    campaign_id: sale.campaign_id,
    campaign_name: sale.campaign_name,
  };
}

function unwrapResponse(value: unknown): unknown {
  const wrapped = record(value);
  return wrapped.data !== undefined ? wrapped.data : value;
}

export async function getChariowSnapshot(
  store: { id?: string; mcp_url?: string | null; access_token_encrypted?: string | null; chariow_api_key_encrypted?: string | null },
  opts?: { from?: string; to?: string; fullHistory?: boolean },
  shared?: ChariowRequestShared
) {
  if (!store.chariow_api_key_encrypted) throw new Error("Reconnecte ta boutique avec une nouvelle clé API Chariow");
  const apiKey = decryptSecret(store.chariow_api_key_encrypted);
  const now = new Date();
  const from = opts?.from ?? new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const to = opts?.to ?? now.toISOString().slice(0, 10);
  const cataloguePromise = shared?.catalogue ?? Promise.all([
    requestChariowApi(apiKey, "/store"),
    listChariowPages(apiKey, "products"),
  ]).then(([storeInfo, products]) => ({ storeInfo, products }));
  if (shared) shared.catalogue = cataloguePromise;
  const salesParams = opts?.fullHistory ? {} : { from, to };
  const [catalogueData, salesPage] = await Promise.all([
    cataloguePromise,
    listChariowPages(apiKey, "sales", salesParams),
  ]);
  const storeInfo = catalogueData.storeInfo;
  const storeData = record(unwrapResponse(storeInfo));
  const sales = salesPage.data.map(safeChariowSale);
  const confirmed = sales.filter((sale) => isConfirmedChariowSaleStatus(sale.status));
  const byCurrency = new Map<string, number>();
  for (const sale of confirmed) {
    const amount = record(sale.amount);
    const value = typeof amount.value === "number" ? amount.value : Number(amount.value);
    const currency = typeof amount.currency === "string" ? amount.currency.toUpperCase() : typeof sale.currency === "string" ? sale.currency.toUpperCase() : "INCONNUE";
    if (Number.isFinite(value)) byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + value);
  }
  const revenueByCurrency = [...byCurrency.entries()].map(([currency, value]) => ({ currency, value: Math.round(value * 100) / 100 }));
  const totalRevenue = revenueByCurrency.length === 1 ? revenueByCurrency[0].value : null;
  const currency = revenueByCurrency.length === 1 ? revenueByCurrency[0].currency : undefined;
  const products = catalogueData.products;
  const salesAnalytics = {
    sales: { count: confirmed.length, value: totalRevenue == null ? null : { value: totalRevenue, currency }, currency, revenueByCurrency },
    products: { sold: confirmed.length },
    customers: { total: record(storeData.stats).total_customers ?? 0 },
    visits: { total: 0, conversion_rate: { formatted: "—" } },
  };
  return {
    store: storeInfo,
    products: { data: products.data },
    sales: { data: sales },
    salesAnalytics,
    storeAnalytics: {},
    coverage: {
      products: collectionCoverage(products.coverage, products.data.length),
      sales: collectionCoverage(salesPage.coverage, salesPage.data.length),
    },
  } satisfies ChariowStoreSnapshot;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// L'API Chariow enveloppe ses réponses ({ message, data, errors }). Pour la boutique
// (get_store), l'objet utile est donc dans `data` : sans ce déballage, ni le nom, ni
// l'URL de la boutique (nécessaire pour construire le lien produit) n'étaient lus.
function unwrapData(value: unknown): Record<string, unknown> {
  const record = asRecord(value);
  const inner = record.data;
  return inner && typeof inner === "object" && !Array.isArray(inner) ? inner as Record<string, unknown> : record;
}

function firstArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  for (const key of ["data", "items", "products", "sales", "results"]) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function numberValue(value: unknown): number | string | null {
  return typeof value === "number" || typeof value === "string" ? value : null;
}

function numericValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function formattedZero(currency: unknown): string {
  return `0 ${text(currency) ?? "XOF"}`;
}

function firstNumeric(...candidates: unknown[]): number | string | null {
  for (const candidate of candidates) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
    if (typeof candidate === "string" && candidate.trim()) {
      // Certaines API renvoient un prix déjà formaté avec la devise, ex. "8 $US"
      // ou "12 500 XOF" : on extrait la partie numérique plutôt que d'abandonner.
      const cleaned = candidate.replace(/[^\d.,-]/g, "").replace(/\s/g, "");
      if (cleaned && Number.isFinite(Number(cleaned.replace(",", ".")))) return Number(cleaned.replace(",", "."));
      if (Number.isFinite(Number(candidate))) return candidate;
    }
  }
  return null;
}

function firstText(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    const value = text(candidate);
    if (value) return value;
  }
  return null;
}

function publicSaleSummary(sale: Record<string, unknown>) {
  const product = asRecord(sale.product);
  const amount = asRecord(sale.amount);
  const rawProductId = sale.product_id ?? product.id ?? product.uuid;
  return {
    status: firstText(sale.status, sale.state) ?? "unknown",
    amount: numericValue(amount.value ?? sale.amount),
    currency: firstText(sale.currency, sale.currency_code, amount.currency),
    created_at: firstText(sale.created_at, sale.createdAt, sale.occurred_at),
    product_id: typeof rawProductId === "string" || typeof rawProductId === "number" ? String(rawProductId) : null,
    product_name: firstText(sale.product_name, product.name, product.title),
  };
}

// Résout uniquement l'hôte de la boutique (sans chemin produit), à partir des
// mêmes candidats que buildProductUrl. Réutilisé (1) pour construire un lien
// produit avec le slug, et (2) comme secours quand aucun slug n'est
// disponible : on préfère renvoyer l'accueil de la boutique plutôt que de
// laisser le lien de destination vide (voir resolveStoreHomeUrl ci-dessous).
function resolveStoreHost(store: Record<string, unknown>, product: Record<string, unknown>): string | null {
  const storeDomain = firstText(store.URL, store.domaine, store.url, asRecord(product.store).url, store.storefront_url, store.domain, store.custom_slug, store.subdomain, store.slug, store.store_slug);
  if (!storeDomain) return null;
  return storeDomain.includes(".") ? storeDomain.replace(/^https?:\/\//, "") : `${storeDomain}.mychariow.com`;
}

// Construit un lien produit à partir d'une boutique + d'un slug quand l'API ne
// renvoie pas d'URL complète toute faite (seulement un identifiant/slug produit).
function buildProductUrl(store: Record<string, unknown>, product: Record<string, unknown>): string | null {
  const slug = firstText(product.slug, product.handle, product.reference);
  if (!slug) return null;
  const host = resolveStoreHost(store, product);
  if (!host) return null;
  return `https://${host.replace(/\/$/, "")}/${slug.replace(/^\//, "")}`;
}

// Accueil de la boutique, utilisé UNIQUEMENT comme dernier recours quand ni un
// champ URL direct sur le produit, ni buildProductUrl (slug + domaine) n'ont
// abouti — typiquement un produit dont `slug` est encore null côté Chariow
// (souvent parce qu'il n'a pas encore été publié). Un lien vers l'accueil de
// la boutique reste un lien VALIDE à soumettre à Meta (contrairement à un champ
// vide), mais ce n'est pas la page du produit : on le signale via
// `urlIsFallback` pour que l'utilisateur le remplace avant de lancer la pub.
function resolveStoreHomeUrl(store: Record<string, unknown>, product: Record<string, unknown>): string | null {
  const host = resolveStoreHost(store, product);
  return host ? `https://${host.replace(/\/$/, "")}` : null;
}

// Chariow ne renvoie pas de compteur de ventes fiable directement sur chaque
// produit via list_products (le champ `sales` y est presque toujours absent ou
// null) : c'est ce qui affichait "0 vente" devant chaque produit alors que les
// ventes totales (get_sales_analytics) étaient correctes. On calcule donc
// nous-mêmes le nombre de ventes confirmées par produit à partir de la liste
// brute des ventes (list_sales), en les regroupant par identifiant produit —
// avec un repli sur le nom du produit si Chariow ne fournit pas d'identifiant
// sur la vente.
function buildProductSalesIndex(rawSales: Record<string, unknown>[]): { byId: Map<string, number>; byName: Map<string, number> } {
  const byId = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const sale of rawSales) {
    if (!isConfirmedChariowSaleStatus(sale.status ?? sale.state)) continue;
    const saleProduct = asRecord(sale.product);
    const productId = firstText(sale.product_id, saleProduct.id, saleProduct.uuid);
    if (productId) {
      byId.set(productId, (byId.get(productId) ?? 0) + 1);
      continue;
    }
    const productName = firstText(sale.product_name, saleProduct.name, saleProduct.title);
    if (productName) {
      byName.set(productName, (byName.get(productName) ?? 0) + 1);
    }
  }
  return { byId, byName };
}

export function normalizeChariowSnapshot(snapshot: ChariowStoreSnapshot, period: { from: string; to: string }): ChariowNormalizedSnapshot {
  const store = unwrapData(snapshot.store);
  const storeAnalytics = asRecord(snapshot.storeAnalytics);
  const salesAnalytics = asRecord(snapshot.salesAnalytics);
  const analytics = { ...salesAnalytics, ...storeAnalytics };
  const sales = asRecord(storeAnalytics.sales ?? salesAnalytics.sales);
  const visits = asRecord(storeAnalytics.visits ?? salesAnalytics.visits);
  const customers = asRecord(storeAnalytics.customers ?? salesAnalytics.customers);
  const analyticsProducts = asRecord(storeAnalytics.products ?? salesAnalytics.products);
  const productRows = firstArray(snapshot.products);
  const rawSales = firstArray(snapshot.sales).map((item) => asRecord(item));
  const productSalesIndex = buildProductSalesIndex(rawSales);
  const products: ChariowProduct[] = productRows.map((item, index) => {
    const product = asRecord(item);
    const price = asRecord(product.price);
    // Chariow expose le prix via `tarification` (objet aux clés françaises :
    // prix, current_price, sale_price, suggested_price) sur certains produits.
    const pricingRaw = product.tarification ?? product.pricing;
    const pricingEntry = asRecord(Array.isArray(pricingRaw) ? pricingRaw[0] : pricingRaw);
    // Dans `pricing`, chaque montant est un objet { value, formatted, short, currency }.
    const currentPrice = asRecord(pricingEntry.current_price);
    const effectivePrice = asRecord(pricingEntry.effective);
    const basePrice = asRecord(pricingEntry.price);
    const resolvedPrice = firstNumeric(
      pricingEntry.prix,
      pricingEntry.current_price,
      pricingEntry.sale_price,
      pricingEntry.suggested_price,
      product.price,
      price.value,
      price.amount,
      price.price,
      product.selling_price,
      product.unit_price,
      product.amount,
      product.cost,
      product.formatted_price,
      product.price_formatted,
      pricingEntry.amount,
      pricingEntry.price,
      currentPrice.value,
      effectivePrice.value,
      basePrice.value,
      currentPrice.formatted,
      pricingEntry.value,
      pricingEntry.unit_price,
      pricingRaw
    );
    const resolvedUrl = firstText(
      product.url,
      product.product_url,
      product.public_url,
      product.storefront_url,
      product.store_url,
      product.page_url,
      product.short_url,
      product.permalink,
      product.share_url,
      product.landing_url,
      product.checkout_url,
      product.sales_url,
      product.link
    ) ?? resolveChariowProductUrl(product) ?? buildProductUrl(store, product);
    // Secours : quand ni un champ URL direct ni le slug ne sont disponibles
    // (produit non publié côté Chariow, le plus souvent), on pointe vers
    // l'accueil de la boutique plutôt que de laisser le lien de destination
    // vide — un champ vide, lui, ne serait jamais rattrapé avant l'envoi à
    // Meta. `urlIsFallback` permet à l'UI (Step2) d'avertir l'utilisateur que
    // ce lien doit être vérifié/remplacé avant de lancer la pub.
    const urlIsFallback = !resolvedUrl;
    const finalUrl = resolvedUrl ?? resolveStoreHomeUrl(store, product);

    // Chariow renvoie les visuels dans `pictures` : { thumbnail, cover } (URL ou null).
    // thumbnail = image carrée de la liste produits ; cover = bannière. On préfère le thumbnail.
    const pictures = asRecord(product.photos ?? product.pictures);
    const resolvedImage = firstText(
      pictures.thumbnail,
      pictures.cover,
      Array.isArray(product.photos) ? (product.photos as unknown[])[0] : product.photos,
      product.image,
      product.image_url,
      product.thumbnail,
      product.thumbnail_url,
      product.cover,
      product.cover_url
    );
    const productId = String(product.id ?? product.uuid ?? index);
    const productName = text(product.nom ?? product.name ?? product.title) ?? "Produit sans nom";
    // On calcule le nombre réel de ventes confirmées pour ce produit à partir
    // de la liste brute des ventes Chariow (voir buildProductSalesIndex
    // ci-dessus), plutôt que de faire confiance à un champ `sales` sur le
    // produit qui n'est presque jamais fourni par l'API Chariow.
    const computedSales = productSalesIndex.byId.get(productId) ?? productSalesIndex.byName.get(productName) ?? null;
    const fallbackSales = typeof product.sales === "number" ? product.sales : null;

    return {
      id: productId,
      name: productName,
      description: text(product.description),
      price: resolvedPrice,
      // La devise d'un produit Chariow se trouve dans ses montants `pricing`
      // (ex. pricing.current_price.currency), pas sur le produit lui-même.
      currency: firstText(product.monnaie, store.monnaie, product.currency, price.currency, price.currency_code, product.currency_code, currentPrice.currency, effectivePrice.currency, basePrice.currency, pricingEntry.currency, pricingEntry.currency_code, store.currency),
      status: text(product.statut ?? product.status ?? product.state),
      image: resolvedImage,
      category: firstText(product.category, asRecord(product.category).name, product.categorie, asRecord(product.categorie).name) ?? undefined,
      type: firstText(product.type, product.product_type) ?? undefined,
      tags: (Array.isArray(product.tags) ? product.tags : []).map(tag => firstText(tag, asRecord(tag).name)).filter((tag): tag is string => Boolean(tag)),
      images: [...new Set([resolvedImage, ...(Array.isArray(product.images) ? product.images : []).map(image => firstText(image, asRecord(image).url, asRecord(image).src))].filter((image): image is string => Boolean(image)))].slice(0, 5),
      shop: firstText(store.nom, store.name, store.store_name) ?? undefined,
      url: finalUrl,
      urlIsFallback,
      createdAt: text(product.created_at ?? product.createdAt),
      sales: computedSales ?? fallbackSales ?? 0,
    };
  });

  const revenue = asRecord(sales.value);
  const currency = revenue.currency ?? sales.currency ?? store.currency;
  const revenueValue = numberValue(revenue.value ?? sales.value);
  const revenueByCurrency = firstArray(sales.revenueByCurrency).flatMap((entry) => {
    const row = asRecord(entry);
    const value = numericValue(row.value);
    return typeof row.currency === "string" && value !== null ? [{ currency: row.currency, value }] : [];
  });
  const conversion = asRecord(visits.conversion_rate ?? visits.conversionRate);
  return {
    storeName: text(store.nom ?? store.name ?? store.store_name) ?? "Boutique Chariow",
    storeStatus: text(store.statut ?? store.status ?? store.connection_status) ?? "connected",
    products,
    // Le client reçoit uniquement les champs d'activité nécessaires à l'interface.
    // Les objets client/paiement bruts (email, téléphone, identifiants) restent côté serveur.
    sales: rawSales.map(publicSaleSummary),
    kpis: {
      period,
      revenue: { value: revenueValue, formatted: text(revenue.formatted) ?? (numericValue(revenueValue) === 0 ? formattedZero(currency) : (revenueValue?.toString() ?? formattedZero(currency))) },
      revenueByCurrency,
      sales: numericValue(sales.count) ?? 0,
      visits: numericValue(visits.total) ?? 0,
      conversionRate: text(conversion.formatted) ?? "—",
      customers: numericValue(customers.total) ?? 0,
      productsSold: numericValue(analyticsProducts.sold) ?? 0,
    },
  };
}

// Identifiant lisible : accepte aussi les identifiants numériques (firstText les ignore).
function idText(...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate;
    if (typeof candidate === "number" && Number.isFinite(candidate)) return String(candidate);
  }
  return null;
}

// Montant d'une vente : Chariow renvoie soit un nombre, soit { value, currency }.
function saleAmountValue(value: unknown): number {
  const row = asRecord(value);
  return numericValue(row.value ?? value) ?? 0;
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatMoney(value: number, currency: string): string {
  return `${Math.round(value).toLocaleString("fr-FR")} ${currency}`;
}

type ProductStat = { count: number; revenueByCurrency: Map<string, number> };

function bumpStat(map: Map<string, ProductStat>, key: string, amount: number, currency: string) {
  const current = map.get(key) ?? { count: 0, revenueByCurrency: new Map<string, number>() };
  current.count += 1;
  current.revenueByCurrency.set(currency, (current.revenueByCurrency.get(currency) ?? 0) + amount);
  map.set(key, current);
}

// Contexte envoyé à l'IA du chat.
// Avant : on envoyait le JSON brut de Chariow (store + liste produits complète avec
// descriptions/images, etc.). Ce JSON est ensuite tronqué à 6 000 caractères dans
// /api/chat : l'IA ne voyait donc que le début (infos boutique, nombre de clients…)
// et jamais les produits ni les ventes.
// Maintenant : un résumé compact et structuré (KPIs, classement produits avec
// ventes + chiffre d'affaires, dernières ventes) qui tient largement dans la limite.
export function serializeChariowContext(snapshot: ChariowStoreSnapshot) {
  const now = new Date();
  const period = {
    from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10),
    to: now.toISOString().slice(0, 10),
  };
  const normalized = normalizeChariowSnapshot(snapshot, period);
  const store = unwrapData(snapshot.store);
  const rawSales = firstArray(snapshot.sales).map((item) => asRecord(item));
  const defaultCurrency = firstText(store.currency, normalized.products.find((product) => product.currency)?.currency) ?? "XOF";

  const byId = new Map<string, ProductStat>();
  const byName = new Map<string, ProductStat>();
  let confirmedCount = 0;
  for (const sale of rawSales) {
    if (!isConfirmedChariowSaleStatus(sale.status ?? sale.state)) continue;
    confirmedCount += 1;
    const saleProduct = asRecord(sale.product);
    const amount = saleAmountValue(sale.amount);
    const currency = firstText(sale.currency, sale.currency_code, asRecord(sale.amount).currency) ?? "INCONNUE";
    const productId = idText(sale.product_id, saleProduct.id, saleProduct.uuid);
    if (productId) {
      bumpStat(byId, productId, amount, currency);
      continue;
    }
    const productName = firstText(sale.product_name, saleProduct.name, saleProduct.title);
    if (productName) bumpStat(byName, productName, amount, currency);
  }

  const nameById = new Map(normalized.products.map((product) => [product.id, product.name] as const));

  const ranked = normalized.products
    .map((product) => {
      const stat = byId.get(product.id) ?? byName.get(product.name);
      return { product, count: stat?.count ?? 0, revenueByCurrency: stat?.revenueByCurrency ?? new Map<string, number>() };
    })
    .sort((a, b) => b.count - a.count);

  const kpis = normalized.kpis;
  const lines: string[] = [];
  lines.push(`Boutique : ${normalized.storeName} (statut : ${normalized.storeStatus})`);
  lines.push(`Période des indicateurs : ${period.from} → ${period.to}`);
  const revenueByCurrency = kpis.revenueByCurrency.map((item) => formatMoney(item.value, item.currency)).join(" · ");
  lines.push(`Chiffre d'affaires par devise : ${revenueByCurrency || "indisponible dans ce résumé; utiliser l'agrégat persistant ci-dessous"}`);
  lines.push(`Ventes : ${kpis.sales} | Visites : ${kpis.visits} | Taux de conversion : ${kpis.conversionRate} | Clients : ${kpis.customers} | Produits vendus : ${kpis.productsSold}`);
  lines.push(`Catalogue : ${normalized.products.length} produit(s)`);

  if (!ranked.length) {
    lines.push("Aucun produit n'a été récupéré dans le catalogue.");
  } else {
    lines.push(`Classement des produits par ventes confirmées (calculé sur les ${rawSales.length} dernières ventes récupérées, dont ${confirmedCount} confirmées ; le chiffre d'affaires par produit correspond à ces mêmes ventes) :`);
    const TOP_PRODUCTS = 12;
    ranked.slice(0, TOP_PRODUCTS).forEach(({ product, count, revenueByCurrency }, index) => {
      const currency = product.currency ?? defaultCurrency;
      const price = product.price !== null && product.price !== "" ? `${product.price} ${currency}` : "prix n/d";
      const revenue = [...revenueByCurrency.entries()].map(([saleCurrency, amount]) => formatMoney(amount, saleCurrency)).join(" · ") || "n/d";
      lines.push(`${index + 1}. ${clip(product.name, 60)} — ${count} vente(s) — CA par devise ${revenue} — prix ${price} — statut ${product.status ?? "n/d"}`);
    });
    if (ranked.length > TOP_PRODUCTS) {
      lines.push(`(+ ${ranked.length - TOP_PRODUCTS} autre(s) produit(s) moins vendus, non détaillés)`);
    }
  }

  const recent = rawSales
    .slice()
    .sort((a, b) => String(b.created_at ?? b.createdAt ?? "").localeCompare(String(a.created_at ?? a.createdAt ?? "")))
    .slice(0, 8);
  if (recent.length) {
    lines.push("Ventes récentes :");
    for (const sale of recent) {
      const saleProduct = asRecord(sale.product);
      const productId = idText(sale.product_id, saleProduct.id, saleProduct.uuid);
      const productName = firstText(sale.product_name, saleProduct.name, saleProduct.title) ?? (productId ? nameById.get(productId) : undefined) ?? "produit inconnu";
      const currency = firstText(asRecord(sale.amount).currency, sale.currency) ?? defaultCurrency;
      const date = String(sale.created_at ?? sale.createdAt ?? "").slice(0, 10) || "date n/d";
      lines.push(`- ${date} | ${clip(productName, 50)} | ${formatMoney(saleAmountValue(sale.amount), currency)} | ${text(sale.status ?? sale.state) ?? "n/d"}`);
    }
  } else {
    lines.push("Aucune vente récente récupérée.");
  }

  return lines.join("\n").slice(0, 4000);
}
