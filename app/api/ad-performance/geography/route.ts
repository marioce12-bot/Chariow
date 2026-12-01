import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getChariowGeography } from "@/lib/chariow/geography";
import { getChariowApiErrorDetails, retryAfterHeader } from "@/lib/chariow/api-errors";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value: string) { return DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value; }
export async function GET(request: Request) {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const params = new URL(request.url).searchParams;
  const storeId = params.get("store_id");
  if (!storeId) return NextResponse.json({ error: "Choisis une boutique.", code: "STORE_REQUIRED" }, { status: 400 });
  const today = new Date().toISOString().slice(0, 10);
  const defaultFrom = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const from = params.get("from") ?? defaultFrom;
  const to = params.get("to") ?? today;
  if (!validDate(from) || !validDate(to) || from > to) return NextResponse.json({ error: "Période invalide.", code: "INVALID_PERIOD" }, { status: 400 });
  const { data: store, error } = await supabase.from("stores")
    .select("id,platform,chariow_api_key_encrypted,connection_status")
    .eq("id", storeId).eq("user_id", user.id).eq("is_active", true).maybeSingle();
  if (error) return NextResponse.json({ error: "Impossible de vérifier la boutique.", code: "STORE_CHECK_FAILED" }, { status: 500 });
  if (!store) return NextResponse.json({ error: "Boutique introuvable.", code: "STORE_NOT_FOUND" }, { status: 404 });
  if (store.platform !== "chariow" || store.connection_status !== "connected") {
    return NextResponse.json({ error: "La boutique Chariow n’est pas connectée.", code: "STORE_NOT_CONNECTED" }, { status: 409 });
  }
  if (!store.chariow_api_key_encrypted) return NextResponse.json({ error: "Reconnecte ta boutique avec une nouvelle clé", code: "CHARIOW_RECONNECT" }, { status: 409 });
  try {
    const analytics = await getChariowGeography(store, { from, to });
    return NextResponse.json(analytics, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const details = getChariowApiErrorDetails(error);
    if (details?.status === 401) {
      await supabase.from("stores").update({ connection_status: "expired", connection_error: details.message, last_verified_at: new Date().toISOString() }).eq("id", store.id).eq("user_id", user.id);
    }
    if (details) {
      return NextResponse.json({ error: details.message, code: `CHARIOW_${details.status}`, missingScopes: details.missingScopes, retryAfterSeconds: details.retryAfterSeconds }, {
        status: details.status === 0 ? 503 : details.status,
        headers: { "Cache-Control": "private, no-store", ...(retryAfterHeader(error) ? { "Retry-After": retryAfterHeader(error)! } : {}) },
      });
    }
    return NextResponse.json({ error: "Les analytics géographiques Chariow sont temporairement indisponibles.", code: "GEOGRAPHY_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
