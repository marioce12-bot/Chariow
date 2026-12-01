import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getCachedActiveStores } from "@/lib/shop/store-list";

const CHARIOW_CUTOFF = Date.parse("2026-11-29T00:00:00.000Z");

export async function GET() {
  const { user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  try {
    const stores = await getCachedActiveStores(user.id);
    const hasFunctionalStore = stores.some((store: any) =>
      store.is_active && ((store.platform === "chariow" && store.has_api_key && store.connection_status === "connected")
        || (store.platform === "shopify" && store.connection_status === "connected")));
    const createdAt = typeof user.created_at === "string" ? Date.parse(user.created_at) : NaN;
    const showChariowConnectionGate = Number.isFinite(createdAt) && createdAt >= CHARIOW_CUTOFF && !hasFunctionalStore;
    const result = NextResponse.json({ stores, show_chariow_connection_gate: showChariowConnectionGate });
    result.headers.set("Cache-Control", "private, no-store, max-age=0");
    return result;
  } catch {
    const result = NextResponse.json({ error: "Impossible de charger les boutiques" }, { status: 500 });
    result.headers.set("Cache-Control", "private, no-store, max-age=0");
    return result;
  }
}

export async function POST() {
  const { user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  return NextResponse.json({
    code: "CHARIOW_API_KEY_REQUIRED",
    error: "L’ajout manuel par URL MCP est désactivé. Connecte ta boutique avec une clé API Chariow.",
  }, { status: 410, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
