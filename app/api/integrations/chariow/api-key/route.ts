import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptSecret } from "@/lib/crypto";
import { resolveUserMaxStores } from "@/lib/plans";
import { invalidateUserStoreList } from "@/lib/shop/cache";
import { ChariowApiError, probeChariowApiKey } from "@/lib/chariow/api-client";

const STORE_ID_PATTERN = /^store_[A-Za-z0-9_-]{2,96}$/;
const REQUIRED_SCOPES = ["store.read", "products.read", "sales.read"];
const CONNECTED_COLUMNS = "id,platform,store_name,logo_url,image,chariow_store_id,is_active,connection_status,connection_error,connected_at,created_at";

type StoreRow = {
  id: string;
  platform: string;
  chariow_store_id: string | null;
  is_active: boolean;
  connection_status: string | null;
  chariow_api_key_encrypted: string | null;
  created_at?: string;
};

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

function validApiKey(value: unknown): value is string {
  return typeof value === "string"
    && value.startsWith("sk_")
    && value.length > 3
    && value.length <= 512
    && !/\s/.test(value);
}

function userMessage(error: unknown) {
  if (!(error instanceof ChariowApiError)) return null;
  if (error.status === 401) return { status: 400, body: { code: "INVALID_API_KEY", error: "Cette clé API Chariow est invalide ou a été révoquée. Vérifie-la ou crée-en une nouvelle." } };
  if (error.status === 403) return {
    status: 403,
    body: {
      code: "MISSING_SCOPES",
      error: error.missingScopes.length
        ? "Cette clé n’a pas les autorisations indiquées par Chariow. Crée une clé avec ces accès."
        : "Chariow a refusé l’accès sans préciser le scope manquant. Vérifie les autorisations de la clé dans Chariow.",
      ...(error.missingScopes.length ? { missing_scopes: error.missingScopes } : {}),
    },
  };
  if (error.status === 429) return {
    status: 429,
    body: {
      code: "RATE_LIMITED",
      error: "Chariow limite temporairement les vérifications. Réessaie dans quelques instants.",
      retry_after_seconds: error.retryAfterSeconds,
    },
  };
  if (error.status >= 500) return { status: 503, body: { code: "CHARIOW_UNAVAILABLE", error: "Chariow est momentanément indisponible. Réessaie dans quelques minutes." } };
  return { status: 502, body: { code: "CHARIOW_API_ERROR", error: "La vérification Chariow a échoué. Réessaie plus tard." } };
}

export async function GET() {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const { data, error } = await supabase
    .from("stores")
    .select("id,chariow_store_id,is_active,connection_status,chariow_api_key_encrypted,created_at")
    .eq("user_id", user.id)
    .eq("platform", "chariow")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return jsonNoStore({ error: "Impossible de lire l’état de la connexion." }, 500);
  const stores = (data ?? []) as StoreRow[];
  const functional = stores.find((store) => store.is_active && store.connection_status === "connected" && Boolean(store.chariow_api_key_encrypted));
  const target = functional ?? stores.find((store) => store.is_active && !store.chariow_api_key_encrypted) ?? stores[0] ?? null;
  const chariowStoreId = target?.chariow_store_id && STORE_ID_PATTERN.test(target.chariow_store_id) ? target.chariow_store_id : null;
  return jsonNoStore({
    connected_by_api_key: Boolean(functional),
    store_id: target?.id ?? null,
    chariow_store_id: chariowStoreId,
    chariow_home_url: "https://app.chariow.com",
  });
}

export async function POST(request: Request) {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;

  const body = await request.json().catch(() => null);
  const apiKey = body?.apiKey;
  const requestedStoreId = typeof body?.storeId === "string" ? body.storeId : null;
  if (!validApiKey(apiKey)) {
    return jsonNoStore({ code: "INVALID_KEY_FORMAT", error: "Colle une clé Chariow qui commence par sk_." }, 400);
  }

  let storeInfo: Record<string, unknown>;
  try {
    const probe = await probeChariowApiKey(apiKey);
    storeInfo = probe.store && typeof probe.store === "object" && !Array.isArray(probe.store)
      ? probe.store as Record<string, unknown>
      : {};
  } catch (error) {
    const result = userMessage(error);
    if (result) return jsonNoStore(result.body, result.status);
    return jsonNoStore({ code: "CHARIOW_UNAVAILABLE", error: "Impossible de vérifier la clé auprès de Chariow. Réessaie plus tard." }, 503);
  }

  const chariowStoreId = typeof storeInfo.id === "string" ? storeInfo.id.trim() : "";
  if (!STORE_ID_PATTERN.test(chariowStoreId)) {
    return jsonNoStore({ code: "INVALID_STORE_RESPONSE", error: "Chariow n’a pas renvoyé un identifiant de boutique valide." }, 502);
  }
  const storeNameCandidate = typeof storeInfo.name === "string" ? storeInfo.name : typeof storeInfo.store_name === "string" ? storeInfo.store_name : "Boutique Chariow";
  const storeName = storeNameCandidate.trim().slice(0, 120) || "Boutique Chariow";
  const logo = typeof storeInfo.logo_url === "string" ? storeInfo.logo_url.slice(0, 2048) : null;

  const { data: ownData, error: ownError } = await supabase
    .from("stores")
    .select("id,platform,chariow_store_id,is_active,connection_status,chariow_api_key_encrypted,created_at")
    .eq("user_id", user.id)
    .eq("platform", "chariow")
    .order("created_at", { ascending: false })
    .limit(50);
  if (ownError) return jsonNoStore({ code: "STORE_LOOKUP_FAILED", error: "Impossible de vérifier ta boutique Vendeo." }, 500);
  const ownStores = (ownData ?? []) as StoreRow[];

  let target: StoreRow | null = null;
  if (requestedStoreId) {
    target = ownStores.find((store) => store.id === requestedStoreId) ?? null;
    if (!target) return jsonNoStore({ code: "STORE_NOT_FOUND", error: "Boutique Vendeo introuvable." }, 404);
    if (target.chariow_store_id && target.chariow_store_id !== chariowStoreId) {
      return jsonNoStore({ code: "STORE_MISMATCH", error: "Cette clé appartient à une autre boutique Chariow. Choisis la bonne boutique Vendeo ou utilise une nouvelle connexion." }, 409);
    }
  } else {
    target = ownStores.find((store) => store.chariow_store_id === chariowStoreId) ?? null;
  }

  // Une seule ligne est réutilisée si elle représente déjà cette boutique, ou si
  // l’utilisateur n’a qu’une seule connexion ancienne à reprendre sans ID connu.
  if (!target) {
    const reusable = ownStores.filter((store) => !store.chariow_api_key_encrypted && ["pending", "expired", "failed", "revoked"].includes(store.connection_status ?? ""));
    if (reusable.length === 1) target = reusable[0];
  }

  const admin = createAdminClient();
  const { data: keyOwners, error: ownerError } = await admin
    .from("stores")
    .select("id,user_id")
    .eq("platform", "chariow")
    .eq("chariow_store_id", chariowStoreId)
    .eq("is_active", true)
    .not("chariow_api_key_encrypted", "is", null)
    .limit(2);
  if (ownerError) return jsonNoStore({ code: "STORE_LOOKUP_FAILED", error: "Impossible de vérifier cette boutique Chariow." }, 500);
  const claimedByAnotherUser = (keyOwners ?? []).find((row: { id: string; user_id: string }) => row.user_id !== user.id);
  if (claimedByAnotherUser) return jsonNoStore({ code: "STORE_ALREADY_CONNECTED", error: "Cette boutique Chariow est déjà reliée à un autre compte Vendeo." }, 409);
  const sameUserKeyStore = (keyOwners ?? []).find((row: { id: string; user_id: string }) => row.user_id === user.id);
  if (sameUserKeyStore && !target) target = ownStores.find((store) => store.id === sameUserKeyStore.id) ?? null;

  const { count, error: countError } = await supabase
    .from("stores")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("is_active", true);
  if (countError) return jsonNoStore({ code: "STORE_LIMIT_CHECK_FAILED", error: "Impossible de vérifier la limite de boutiques." }, 500);
  const maxStores = await resolveUserMaxStores(supabase, user.id);
  if ((!target || !target.is_active) && (count ?? 0) >= maxStores) {
    return jsonNoStore({ code: "STORE_LIMIT", error: `Ton abonnement autorise ${maxStores} boutiques maximum.`, maxStores }, 403);
  }

  let encryptedKey: string;
  try {
    encryptedKey = encryptSecret(apiKey);
  } catch {
    return jsonNoStore({ code: "ENCRYPTION_UNAVAILABLE", error: "La connexion sécurisée est momentanément indisponible." }, 500);
  }

  const now = new Date().toISOString();
  const savedValues = {
    user_id: user.id,
    platform: "chariow",
    store_name: storeName,
    logo_url: logo,
    chariow_store_id: chariowStoreId,
    chariow_api_key_encrypted: encryptedKey,
    mcp_url: null,
    access_token_encrypted: null,
    refresh_token_encrypted: null,
    connection_status: "connected",
    connection_error: null,
    connected_at: now,
    last_verified_at: now,
    connected_scopes: REQUIRED_SCOPES,
    token_expires_at: null,
    is_active: true,
    updated_at: now,
  };

  const saved = target
    ? await supabase.from("stores").update(savedValues).eq("id", target.id).eq("user_id", user.id).select(CONNECTED_COLUMNS).single()
    : await supabase.from("stores").insert(savedValues).select(CONNECTED_COLUMNS).single();
  if (saved.error) {
    if (saved.error.code === "23505") return jsonNoStore({ code: "STORE_ALREADY_CONNECTED", error: "Cette boutique Chariow est déjà reliée à un autre compte Vendeo." }, 409);
    return jsonNoStore({ code: "STORE_SAVE_FAILED", error: "La clé est valide, mais Vendeo n’a pas pu enregistrer la connexion. Réessaie." }, 500);
  }

  invalidateUserStoreList(user.id);
  return jsonNoStore({ store: { ...saved.data, has_api_key: true } }, target ? 200 : 201);
}
