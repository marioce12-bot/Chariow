import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getChariowSnapshot } from "@/lib/chariow/analytics";
import { chariowSaleRows } from "@/lib/chariow/sales-rows";
import { autoMapChariowCampaigns } from "@/lib/attribution/auto-map";
import { notifyChariowSales } from "@/lib/chariow/sale-notifications";
import { getChariowApiErrorDetails, retryAfterHeader } from "@/lib/chariow/api-errors";
import { invalidateChariowAnalytics } from "@/lib/chariow/analytics-cache";
import { invalidateCachedStoreProducts } from "@/lib/shop/products";
import { invalidateUserStoreList } from "@/lib/shop/cache";
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`);
}
export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const supabase = createAdminClient();
  const { data: stores, error } = await supabase.from("stores").select("id,user_id,chariow_api_key_encrypted,store_name,connected_at,sales_last_synced_at").eq("platform", "chariow").eq("is_active", true).eq("connection_status", "connected");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const results: Array<Record<string, unknown>> = [];
  let retryAfter: string | undefined;
  for (const store of stores ?? []) {
    try {
      if (!store.chariow_api_key_encrypted) throw new Error("Reconnecte ta boutique avec une nouvelle clé");
      const to = new Date().toISOString().slice(0, 10);
      const since = store.sales_last_synced_at ?? store.connected_at;
      const from = since ? new Date(new Date(since).getTime() - 86400000).toISOString().slice(0, 10) : to;
      const snapshot = await getChariowSnapshot(store, { from, to });
      const rows = chariowSaleRows(store.id, snapshot.sales, store.user_id);
      if (rows.length) {
        const { error: upsertError } = await supabase.from("chariow_sales").upsert(rows, { onConflict: "chariow_sale_id" });
        if (upsertError) throw upsertError;
      }
      try {
        await notifyChariowSales(store, snapshot.sales);
      } catch (notificationError) {
        console.error("chariow sync: sale notification failed", store.id, notificationError instanceof Error ? notificationError.message : "unknown");
      }
      let campaignsMapped = 0;
      try {
        campaignsMapped = await autoMapChariowCampaigns(supabase, store, rows);
      } catch (mapError) {
        console.error("chariow sync: auto-map failed", store.id, mapError instanceof Error ? mapError.message : "unknown");
      }
      await supabase.from("stores").update({ connection_status: "connected", last_verified_at: new Date().toISOString(), connection_error: null, sales_last_synced_at: new Date().toISOString(), sales_last_sync_complete: snapshot.coverage?.sales.complete ?? false, sales_sync_error: snapshot.coverage?.sales.reason ?? null }).eq("id", store.id);
      invalidateChariowAnalytics(store.id);
      invalidateCachedStoreProducts(store.id);
      invalidateUserStoreList(store.user_id);
      results.push({ store_id: store.id, store_name: store.store_name, sales_synced: rows.length, coverage: snapshot.coverage, campaigns_mapped: campaignsMapped });
    } catch (syncError) {
      const details = getChariowApiErrorDetails(syncError);
      if (details?.status === 401) await supabase.from("stores").update({ connection_status: "expired", connection_error: "Reconnecte ta boutique avec une nouvelle clé", last_verified_at: new Date().toISOString() }).eq("id", store.id);
      retryAfter ??= retryAfterHeader(syncError);
      results.push({ store_id: store.id, error: details?.message ?? (syncError instanceof Error ? syncError.message : String(syncError)), ...(details ? { status: details.status, missingScopes: details.missingScopes, retryAfterSeconds: details.retryAfterSeconds } : {}) });
    }
  }
  return NextResponse.json({ synced: results }, { headers: retryAfter ? { "Retry-After": retryAfter } : undefined });
}
// Vercel Cron appelle les routes en GET (jamais en POST).
export async function GET(request: Request) { return POST(request); }
