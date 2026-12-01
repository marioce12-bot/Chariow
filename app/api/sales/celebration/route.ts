import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCelebrationSales } from "@/lib/chariow/celebration";
import { getChariowApiErrorDetails, retryAfterHeader } from "@/lib/chariow/api-errors";
export async function POST() {
  try {
    const auth = await requireUser();
    if (!auth.user) return auth.response;
    const admin = createAdminClient();
    const { data: stores, error } = await admin.from("stores").select("id,user_id,chariow_api_key_encrypted").eq("user_id", auth.user.id).eq("platform", "chariow").eq("is_active", true).eq("connection_status", "connected");
    if (error || !stores) return NextResponse.json({ celebrate: false });
    let count = 0;
    const apiErrors: Array<{ store_id: string; error: string; status: number; missingScopes?: string[]; retryAfterSeconds?: number }> = [];
    let retryAfter: string | undefined;
    for (const store of stores) {
      try {
        const observedAt = new Date();
        const { data: baseline, error: baselineError } = await admin.from("chariow_celebration_baselines").select("baseline_at").eq("store_id", store.id).maybeSingle();
        if (baselineError) continue;
        const from = baseline?.baseline_at ? new Date(baseline.baseline_at).toISOString().slice(0, 10) : observedAt.toISOString().slice(0, 10);
        const to = observedAt.toISOString().slice(0, 10);
        const candidates = await fetchCelebrationSales(store, { from, to });
        const { data, error: rpcError } = await admin.rpc("consume_chariow_celebration_sales", { p_user_id: auth.user.id, p_store_id: store.id, p_candidates: candidates, p_observed_at: observedAt.toISOString() });
        if (!rpcError && typeof data === "number") count += data;
        else if (!rpcError && data && typeof data === "object" && "count" in data) count += Number((data as {count: number}).count) || 0;
      } catch (error) {
        const details = getChariowApiErrorDetails(error);
        if (details?.status === 401) await admin.from("stores").update({ connection_status: "expired", connection_error: "Reconnecte ta boutique avec une nouvelle clé", last_verified_at: new Date().toISOString() }).eq("id", store.id);
        if (details) {
          retryAfter ??= retryAfterHeader(error);
          apiErrors.push({ store_id: store.id, error: details.message, status: details.status, ...(details.missingScopes.length ? { missingScopes: details.missingScopes } : {}), ...(details.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: details.retryAfterSeconds }) });
        }
      }
    }
    const status = apiErrors.find((error) => error.status === 429)?.status ?? apiErrors.find((error) => error.status === 403)?.status ?? apiErrors.find((error) => error.status === 401)?.status;
    return NextResponse.json({ celebrate: count > 0, count, ...(apiErrors.length ? { errors: apiErrors } : {}) }, { status: status ?? 200, headers: retryAfter ? { "Retry-After": retryAfter } : undefined });
  } catch {
    return NextResponse.json({ celebrate: false });
  }
}
