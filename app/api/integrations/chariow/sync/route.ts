import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { chariowSaleRows } from "@/lib/chariow/sales-rows";
import { getChariowSnapshot } from "@/lib/chariow/analytics";
import { getChariowApiErrorDetails, retryAfterHeader } from "@/lib/chariow/api-errors";
import { notifyChariowSales } from "@/lib/chariow/sale-notifications";
import { invalidateChariowAnalytics } from "@/lib/chariow/analytics-cache";
import { invalidateCachedStoreProducts } from "@/lib/shop/products";
import { invalidateUserStoreList } from "@/lib/shop/cache";
type SyncStore = { id: string; chariow_api_key_encrypted: string | null; store_name: string; user_id: string; connected_at?: string | null; sales_last_synced_at?: string | null };
async function syncStore(supabase: ReturnType<typeof createAdminClient>, store: SyncStore) {
  if (!store.chariow_api_key_encrypted) throw new Error("Reconnecte ta boutique avec une nouvelle clé");
  const to = new Date().toISOString().slice(0, 10);
  const since = store.sales_last_synced_at ?? store.connected_at;
  const from = since ? new Date(new Date(since).getTime() - 86400000).toISOString().slice(0, 10) : to;
  const snapshot = await getChariowSnapshot(store, { from, to });
  const rows = chariowSaleRows(store.id, snapshot.sales, store.user_id);
  if (rows.length) {
    const { error } = await supabase.from("chariow_sales").upsert(rows, { onConflict: "chariow_sale_id" });
    if (error) throw error;
  }
  try {
    await notifyChariowSales(store, snapshot.sales);
  } catch (notificationError) {
    console.error("chariow manual sync: sale notification failed", store.id, notificationError instanceof Error ? notificationError.message : "unknown");
  }
  await supabase.from("stores").update({ connection_status: "connected", last_verified_at: new Date().toISOString(), connection_error: null, sales_last_synced_at: new Date().toISOString(), sales_last_sync_complete: snapshot.coverage?.sales.complete ?? false, sales_sync_error: snapshot.coverage?.sales.reason ?? null }).eq("id", store.id).eq("user_id", store.user_id);
  invalidateChariowAnalytics(store.id);
  invalidateCachedStoreProducts(store.id);
  invalidateUserStoreList(store.user_id);
  return { store_id: store.id, store_name: store.store_name, sales_synced: rows.length, coverage: snapshot.coverage };
}
export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const isCron = Boolean(cronSecret && request.headers.get("authorization") === `Bearer ${cronSecret}`);
  const auth = await requireUser();
  if (!isCron && !auth.user) return auth.response;
  const userId = auth.user?.id;
  const db = createAdminClient();
  let query = db.from("stores").select("id,chariow_api_key_encrypted,store_name,user_id,connected_at,sales_last_synced_at").eq("platform", "chariow").eq("is_active", true).eq("connection_status", "connected");
  const { data: stores, error } = userId ? await query.eq("user_id", userId) : await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const results: Array<Record<string, unknown>> = [];
  let retryAfter: string | undefined;
  for (const store of stores ?? []) {
    try {
      results.push(await syncStore(db, store));
    } catch (syncError) {
      const details = getChariowApiErrorDetails(syncError);
      if (details?.status === 401) await db.from("stores").update({ connection_status: "expired", connection_error: "Reconnecte ta boutique avec une nouvelle clé", last_verified_at: new Date().toISOString() }).eq("id", store.id);
      retryAfter ??= retryAfterHeader(syncError);
      results.push({ store_id: store.id, error: details?.message ?? (syncError instanceof Error ? syncError.message : String(syncError)), ...(details ? { status: details.status, missingScopes: details.missingScopes, retryAfterSeconds: details.retryAfterSeconds } : {}) });
    }
  }
  return NextResponse.json({ synced: results }, { headers: retryAfter ? { "Retry-After": retryAfter } : undefined });
}
