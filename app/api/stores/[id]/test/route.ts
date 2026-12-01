import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { requestChariowApi } from "@/lib/chariow/api-client";
import { getChariowApiErrorDetails, retryAfterHeader } from "@/lib/chariow/api-errors";
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, user, response } = await requireUser();
  if (!user) return response;
  const { id } = await params;
  const { data: store, error } = await supabase.from("stores").select("id,store_name,platform,chariow_api_key_encrypted,connection_status").eq("id", id).eq("user_id", user.id).eq("is_active", true).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!store) return NextResponse.json({ error: "Boutique introuvable" }, { status: 404 });
  if (store.platform === "shopify") {
    try {
      const snapshot = await (await import("@/lib/shopify/client")).getShopifyProductSnapshot(store);
      return NextResponse.json({ ok: true, store_name: store.store_name, has_store_data: Boolean(snapshot.store), has_products: Boolean(snapshot.products), has_analytics: "salesAnalytics" in snapshot ? Boolean(snapshot.salesAnalytics) : Boolean(snapshot.sales) });
    } catch (testError) {
      console.error("Shopify connection test error", testError instanceof Error ? testError.message : "unknown");
      return NextResponse.json({ error: "La connexion Shopify n’a pas pu être vérifiée. Réautorise l’application et vérifie ses permissions." }, { status: 502 });
    }
  }
  if (store.platform !== "chariow") return NextResponse.json({ error: "Plateforme non prise en charge" }, { status: 400 });
  if (!store.chariow_api_key_encrypted) return NextResponse.json({ error: "Reconnecte ta boutique avec une nouvelle clé", code: "CHARIOW_RECONNECT" }, { status: 409 });
  try {
    const apiKey = decryptSecret(store.chariow_api_key_encrypted);
    const [storeInfo, products, sales] = await Promise.all([
      requestChariowApi(apiKey, "/store"),
      requestChariowApi(apiKey, "/products", { per_page: 1 }),
      requestChariowApi(apiKey, "/sales", { per_page: 1 }),
    ]);
    return NextResponse.json({ ok: true, store_name: store.store_name, has_store_data: Boolean(storeInfo), has_products: Boolean(products), has_analytics: Boolean(sales) });
  } catch (testError) {
    const details = getChariowApiErrorDetails(testError);
    if (details?.status === 401) {
      await supabase.from("stores").update({ connection_status: "expired", connection_error: details.message, last_verified_at: new Date().toISOString() }).eq("id", store.id).eq("user_id", user.id);
    }
    if (details) return NextResponse.json({ error: details.message, code: `CHARIOW_${details.status}`, missingScopes: details.missingScopes, retryAfterSeconds: details.retryAfterSeconds }, { status: details.status || 503, headers: retryAfterHeader(testError) ? { "Retry-After": retryAfterHeader(testError)! } : undefined });
    console.error("Chariow connection test error", testError instanceof Error ? testError.message : "unknown");
    return NextResponse.json({ error: "La connexion Chariow n’a pas pu être vérifiée. Reconnecte ta boutique avec une nouvelle clé." }, { status: 502 });
  }
}
