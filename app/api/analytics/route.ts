import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getChariowSnapshot, normalizeChariowSnapshot } from "@/lib/chariow/analytics";
import { getChariowApiErrorDetails, retryAfterHeader } from "@/lib/chariow/api-errors";
import { isConfirmedChariowSaleStatus } from "@/lib/chariow/sales";
import { createAdminClient } from "@/lib/supabase/admin";
import { chariowSaleRows } from "@/lib/chariow/sales-rows";
import { mergeSaleDetails } from "@/lib/chariow/sale-details";
import { addDays, buildOverviewFromPages, buildProductPerformance, daysBetween, type SaleRow } from "@/lib/overview-aggregates";
import { fetchAllPages } from "@/lib/paginated-query";
import { DEFAULT_TARGET_MARGIN } from "@/lib/unit-economics";
import { getDashboardAnalyticsPeriods, shareDashboardAnalyticsSnapshots } from "@/lib/dashboard-analytics-periods";
import { getCachedChariowAnalytics } from "@/lib/chariow/analytics-cache";
import type { ChariowRequestShared } from "@/lib/chariow/analytics";
import { invalidateUserStoreList } from "@/lib/shop/cache";

type AnalyticsSaleRow = SaleRow & { amount: number | string | null; product_id: string | null };

// Cookie lisible cote navigateur (non httpOnly, sans donnee sensible) : il permet
// d'afficher un message clair quand Chariow est en panne (voir ChariowStatusNotice).
const STATUS_COOKIE = "vendeo_chariow_status";
function withStatus(response: NextResponse, status: "unavailable" | "expired" | null) {
  if (status) response.cookies.set(STATUS_COOKIE, status, { path: "/", maxAge: 15 * 60, sameSite: "lax" });
  else response.cookies.delete(STATUS_COOKIE);
  return response;
}

// Le serveur MCP de Chariow ne repond pas : timeout (20 s), erreur reseau ou erreur 5xx.
function isChariowDown(message: string) {
  return /timeout|timed out|aborted|fetch failed|ECONN|ENOTFOUND|returned 5\d\d/i.test(message);
}

async function analyticsResponse(request: Request, shared?: ChariowRequestShared) {
  const { supabase, user, response } = await requireUser();
  if (!user) return response;
  const params = new URL(request.url).searchParams;
  const storeId = params.get("store_id");
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;
  const query = supabase
    .from("stores")
    .select("id, platform, store_name, chariow_api_key_encrypted, connection_status, connected_at")
    .eq("user_id", user.id)
    .eq("is_active", true);
  const { data: store, error } = await (storeId ? query.eq("id", storeId).maybeSingle() : query.limit(1).maybeSingle());
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!store) return NextResponse.json({ error: "Aucune boutique active" }, { status: 404 });
  if (store.platform === "shopify") {
    const { shopifyDashboardResponse } = await import("@/lib/shopify/dashboard");
    return shopifyDashboardResponse(supabase, user.id, store, { from, to });
  }
  try {
    let fetchedFromChariow = false;
    const cacheNow = new Date();
    const cacheFrom = from ?? new Date(cacheNow.getFullYear(), cacheNow.getMonth(), 1).toISOString().slice(0, 10);
    const cacheTo = to ?? cacheNow.toISOString().slice(0, 10);
    const snapshot = await getCachedChariowAnalytics({
      userId: user.id,
      storeId: store.id,
      from: cacheFrom,
      to: cacheTo,
      forceRefresh: request.headers.get("x-vendeo-refresh") === "1",
      load: () => { fetchedFromChariow = true; return getChariowSnapshot(store, { from, to }, shared); },
    });
    // Enregistre tout de suite les ventes renvoyées par Chariow : la synchro automatique ne tourne qu'une fois
    // par nuit, donc sans cela une vente faite dans la journée n'apparaissait pas dans les chiffres du tableau
    // de bord (toujours à 0) jusqu'au lendemain. Une erreur ici ne doit jamais bloquer l'affichage.
    let persistenceError = false;
    if (fetchedFromChariow) {
      try {
        const freshRows = chariowSaleRows(store.id, snapshot.sales, user.id);
        if (freshRows.length) {
          // Client admin : la table n'autorise que la lecture à l'utilisateur. La boutique a déjà été vérifiée comme sienne ci-dessus.
          const { error: upsertError } = await createAdminClient().from("chariow_sales").upsert(freshRows, { onConflict: "chariow_sale_id" });
          if (upsertError) { persistenceError = true; console.error("Chariow sales upsert error", upsertError.message); }
        }
      } catch (syncError) {
        persistenceError = true;
        console.error("Chariow sales upsert failed", syncError instanceof Error ? syncError.message : syncError);
      }
    }
    if (!from && !to && fetchedFromChariow) {
      await createAdminClient().from("stores").update({
        sales_last_synced_at: new Date().toISOString(),
        sales_last_sync_complete: !persistenceError && snapshot.coverage?.sales.complete === true,
        sales_sync_error: persistenceError ? "Les ventes n’ont pas pu être enregistrées." : snapshot.coverage?.sales.reason ?? null,
      }).eq("id", store.id).eq("user_id", user.id);
    }
    const normalized = normalizeChariowSnapshot(snapshot, { from: from ?? "", to: to ?? "" });
    const now = new Date();
    const periodFrom = from || normalized.kpis.period.from || new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const periodTo = to || normalized.kpis.period.to || now.toISOString().slice(0, 10);
    const periodDays = daysBetween(periodFrom, periodTo);
    const previousFrom = addDays(periodFrom, -periodDays);
    const previousTo = addDays(periodFrom, -1);
    const loadSales = (start: string, end: string) => fetchAllPages<AnalyticsSaleRow>((pageFrom, pageTo) =>
      supabase
        .from("chariow_sales")
        .select("status,amount,net_amount,currency,occurred_at,customer_id,product_id")
        .eq("store_id", store.id)
        .gte("occurred_at", `${start}T00:00:00.000Z`)
        .lte("occurred_at", `${end}T23:59:59.999Z`)
        .order("occurred_at", { ascending: true })
      .range(pageFrom, pageTo) as unknown as Promise<{ data: AnalyticsSaleRow[] | null; error: unknown | null }>,
    );
    // Quand Chariow certifie la pagination complète, le snapshot est déjà la
    // source courante utilisée pour l'upsert et pour le détail affiché. Réutiliser
    // ces lignes évite de re-télécharger les mêmes ventes depuis le ledger. Si la
    // couverture est partielle/inconnue, garder le ledger comme source complète.
    const currentSnapshotRows = snapshot.coverage?.sales.complete === true
      ? chariowSaleRows(store.id, snapshot.sales, user.id, { includeCustomerId: true })
        .filter((sale) => sale.occurred_at !== null && sale.occurred_at >= `${periodFrom}T00:00:00.000Z` && sale.occurred_at <= `${periodTo}T23:59:59.999Z`) as AnalyticsSaleRow[]
      : null;
    const [current, previous] = await Promise.all([
      currentSnapshotRows === null ? loadSales(periodFrom, periodTo) : Promise.resolve({ rows: currentSnapshotRows, error: null }),
      loadSales(previousFrom, previousTo),
    ]);

    // Preserve historical dashboard KPIs: gross amount, and do not overwrite
    // the snapshot values when there are no confirmed sales in the period.
    if (current.error) console.error("Chariow sales query error (current period)", current.error);
    if (previous.error) console.error("Chariow sales query error (previous period)", previous.error);
    if (!current.error) {
      const byCurrency = new Map<string, number>();
      let confirmedSales = 0;
      for (const sale of current.rows) {
        if (!isConfirmedChariowSaleStatus(sale.status)) continue;
        confirmedSales += 1;
        const currency = sale.currency?.trim() ? sale.currency.trim().toUpperCase() : "INCONNUE";
        byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + (Number(sale.amount) || 0));
      }
      if (confirmedSales > 0) {
        const revenueByCurrency = [...byCurrency.entries()].map(([currency, value]) => ({ currency, value: Math.round(value * 100) / 100 }));
        normalized.kpis.revenueByCurrency = revenueByCurrency;
        normalized.kpis.sales = confirmedSales;
        if (revenueByCurrency.length === 1 && revenueByCurrency[0].currency !== "INCONNUE") {
          const grossRevenue = revenueByCurrency[0].value;
          normalized.kpis.revenue = { value: grossRevenue, formatted: `${grossRevenue.toLocaleString("fr-FR")} ${revenueByCurrency[0].currency}` };
        } else {
          normalized.kpis.revenue = { value: null, formatted: "Ventilé par devise" };
        }
      }
    }

    const targetCurrency = normalized.products.find((product) => product.currency)?.currency?.toUpperCase()
      ?? normalized.kpis.revenueByCurrency?.find((item) => item.currency !== "INCONNUE")?.currency
      ?? "XOF";
    const productPerformance = buildProductPerformance(
      current.rows,
      normalized.products.map((product) => ({ id: product.id, name: product.name, image: product.image })),
      targetCurrency,
    );
    const overview = buildOverviewFromPages(current, previous, targetCurrency, periodFrom, periodTo, store.connected_at ?? null, DEFAULT_TARGET_MARGIN);
    // Le nom de la boutique n'était enregistré qu'à la connexion : une boutique renommée sur Chariow
    // gardait son ancien nom dans Vendeo. Le snapshot vient de Chariow, on resynchronise le nom.
    const liveStoreName = normalized.storeName?.trim().slice(0, 120);
    if (liveStoreName && liveStoreName !== "Boutique Chariow" && liveStoreName !== store.store_name) {
      await Promise.resolve(createAdminClient().from("stores").update({ store_name: liveStoreName }).eq("id", store.id).eq("user_id", user.id)).catch(() => undefined);
    }
    const success = withStatus(NextResponse.json({
      store: { name: normalized.storeName, status: store.connection_status, connectedAt: store.connected_at ?? null },
      // `sales` est enrichi avec `id` et `details` (infos brutes Chariow lisibles) pour la fenêtre « Détail ».
      snapshot: { ...normalized, coverage: snapshot.coverage, persistenceError, sales: mergeSaleDetails(normalized.sales, snapshot.sales), overview, productPerformance },
    }), null);
    success.headers.set("Cache-Control", "private, max-age=60, stale-while-revalidate=120");
    return success;
  } catch (analyticsError) {
    const message = analyticsError instanceof Error ? analyticsError.message : String(analyticsError);
    console.error("Chariow analytics error", message);
    const apiError = getChariowApiErrorDetails(analyticsError);
    if (apiError?.status === 401 || message === "Reconnecte ta boutique avec une nouvelle clé API Chariow") {
      await supabase.from("stores").update({ connection_status: "expired", connection_error: "Reconnecte ta boutique avec une nouvelle clé", last_verified_at: new Date().toISOString() }).eq("id", store.id).eq("user_id", user.id);
      invalidateUserStoreList(user.id);
      return withStatus(NextResponse.json({ error: "Reconnecte ta boutique avec une nouvelle clé", code: "CHARIOW_EXPIRED" }, { status: 401 }), "expired");
    }
    if (apiError?.status === 403) {
      return withStatus(NextResponse.json({ error: apiError.message, code: "CHARIOW_SCOPES_MISSING", missingScopes: apiError.missingScopes }, { status: 403 }), "unavailable");
    }
    if (apiError?.status === 429) {
      const retryAfter = retryAfterHeader(analyticsError);
      return withStatus(NextResponse.json({ error: apiError.message, code: "CHARIOW_RATE_LIMITED", retryAfterSeconds: apiError.retryAfterSeconds }, { status: 429, headers: retryAfter ? { "Retry-After": retryAfter } : undefined }), "unavailable");
    }
    if (isChariowDown(message)) {
      return withStatus(NextResponse.json({ error: "Chariow ne répond pas pour le moment", code: "CHARIOW_UNAVAILABLE" }, { status: 503 }), "unavailable");
    }
    return withStatus(NextResponse.json({ error: "Les données Chariow sont momentanément indisponibles", code: "CHARIOW_UNAVAILABLE" }, { status: 502 }), "unavailable");
  }
}

async function responseBody(response: Response) {
  try { return await response.json() as Record<string, unknown>; }
  catch { return null; }
}
function chariowStatus(body: Record<string, unknown> | null): "unavailable" | "expired" | null {
  if (body?.code === "CHARIOW_EXPIRED") return "expired";
  if (body?.code === "CHARIOW_UNAVAILABLE") return "unavailable";
  return null;
}
function requestWithUrl(request: Request, url: URL) {
  return new Request(url, { method: "GET", headers: request.headers });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.get("dashboard_periods") !== "1") return analyticsResponse(request);

  const ranges = getDashboardAnalyticsPeriods(new Date());
  const shared: ChariowRequestShared = {};
  const monthUrl = new URL(request.url);
  monthUrl.searchParams.delete("dashboard_periods");
  monthUrl.searchParams.delete("from");
  monthUrl.searchParams.delete("to");
  const rolling30Url = new URL(monthUrl);
  rolling30Url.searchParams.set("from", ranges.rolling30Days.from);
  rolling30Url.searchParams.set("to", ranges.rolling30Days.to);
  const selectedFrom = params.get("from");
  const selectedTo = params.get("to");
  const selectedPeriodUrl = selectedFrom && selectedTo ? new URL(monthUrl) : null;
  if (selectedPeriodUrl) {
    selectedPeriodUrl.searchParams.set("from", selectedFrom!);
    selectedPeriodUrl.searchParams.set("to", selectedTo!);
  }
  const [monthResponse, rolling30Response, selectedPeriodResponse] = await Promise.all([
    analyticsResponse(requestWithUrl(request, monthUrl), shared),
    analyticsResponse(requestWithUrl(request, rolling30Url), shared),
    selectedPeriodUrl ? analyticsResponse(requestWithUrl(request, selectedPeriodUrl), shared) : Promise.resolve(null),
  ]);
  const [monthBody, rolling30Body, selectedPeriodBody] = await Promise.all([
    responseBody(monthResponse),
    responseBody(rolling30Response),
    selectedPeriodResponse ? responseBody(selectedPeriodResponse) : Promise.resolve(null),
  ]);
  if (!monthResponse.ok && !rolling30Response.ok) return monthResponse;

  const primaryBody = monthResponse.ok ? monthBody : rolling30Body;
  const payload = shareDashboardAnalyticsSnapshots(
    monthResponse.ok ? monthBody as { snapshot?: unknown } | null : null,
    rolling30Response.ok ? rolling30Body as { snapshot?: unknown } | null : null,
    selectedPeriodResponse?.ok ? selectedPeriodBody as { snapshot?: unknown } | null : null,
  );
  const combined = NextResponse.json({
    ...(primaryBody ?? {}),
    ...payload,
    periodError: rolling30Response.ok ? null : rolling30Body?.error ?? "La période glissante est indisponible.",
    selectedPeriodError: !selectedPeriodResponse || selectedPeriodResponse.ok ? null : selectedPeriodBody?.error ?? "La période sélectionnée est indisponible.",
  });
  if (combined.ok) combined.headers.set("Cache-Control", "private, max-age=60, stale-while-revalidate=120");
  if ((primaryBody?.store as { platform?: string } | undefined)?.platform === "shopify") return combined;
  // Une période secondaire peut échouer (par exemple une plage historique
  // partielle) alors que le dashboard principal est bien chargé. Dans ce cas,
  // ne pas écrire le cookie d'erreur : sinon ChariowStatusNotice affiche une
  // fausse alerte de reconnexion alors que la boutique est toujours connectée.
  const status = monthResponse.ok || rolling30Response.ok
    ? null
    : chariowStatus(monthBody ?? rolling30Body);
  return withStatus(combined, status);
}
