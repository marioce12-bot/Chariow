import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { validateChariowRedirectUri } from "@/lib/chariow/oauth";
import { CHARIOW_MCP_URL } from "@/lib/chariow/types";
import { resolveUserMaxStores } from "@/lib/plans";
import crypto from "node:crypto";
import { invalidateUserStoreList } from "@/lib/shop/cache";

// Cookie lu par ChariowStatusNotice pour afficher un message clair au retour sur le dashboard.
const STATUS_COOKIE = "vendeo_chariow_status";

function base64UrlEncode(buffer: Buffer) {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function generatePkce() {
  // Ensure length >= 43 chars for code_verifier (required by token endpoint)
  const codeVerifier = base64UrlEncode(crypto.randomBytes(48));
  const hash = crypto.createHash("sha256").update(codeVerifier).digest();
  const codeChallenge = base64UrlEncode(hash);
  return { codeVerifier, codeChallenge };
}

function redactRegistrationBody(value: unknown, key = ""): unknown {
  if (/(secret|token|password|authorization|api.?key|private[_-]?key|credential)/i.test(key)) {
    return "[redacted]";
  }
  if (Array.isArray(value)) return value.map((item) => redactRegistrationBody(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([childKey, childValue]) => [
        childKey,
        redactRegistrationBody(childValue, childKey),
      ]),
    );
  }
  if (typeof value === "string") {
    return value
      .replace(/\bBearer\s+[^\s"']+/gi, "Bearer [redacted]")
      .replace(/\b(client[_-]?secret|access[_-]?token|refresh[_-]?token|api[_-]?key|password)(\s*[:=]\s*)[^,\s"']+/gi, "$1$2[redacted]");
  }
  return value;
}

function parseRegistrationBody(bodyText: string): unknown {
  if (!bodyText) return {};
  try {
    return JSON.parse(bodyText);
  } catch {
    return bodyText;
  }
}

function getRegistrationClientId(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const clientId = (body as Record<string, unknown>).client_id;
  return typeof clientId === "string" && clientId.trim() ? clientId.trim() : null;
}

export async function GET(request: Request) {
  if (process.env.CHARIOW_OAUTH_ENABLED !== "true") {
    return NextResponse.json({
      code: "CHARIOW_API_KEY_REQUIRED",
      error: "La connexion OAuth Chariow est désactivée. Utilise le parcours par clé API.",
    }, { status: 410, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
  const redirectValidation = validateChariowRedirectUri(process.env.CHARIOW_OAUTH_REDIRECT_URI);
  if ("error" in redirectValidation) {
    console.error("Invalid CHARIOW_OAUTH_REDIRECT_URI", { reason: redirectValidation.error });
    return NextResponse.json({ error: "Configuration OAuth Chariow invalide" }, { status: 500 });
  }
  const redirectUri = redirectValidation.redirectUri;

  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;

  const requestedStoreId = new URL(request.url).searchParams.get("store_id");
  let existing: { id: string } | null = null;

  // Reuse the user's existing Chariow store for reconnection, especially on Starter.
  if (requestedStoreId) {
    const { data, error: findErr } = await supabase
      .from("stores")
      .select("id")
      .eq("id", requestedStoreId)
      .eq("user_id", user.id)
      .eq("platform", "chariow")
      .maybeSingle();
    if (findErr) return NextResponse.json({ error: findErr.message }, { status: 500 });
    existing = data;
    if (!existing) return NextResponse.json({ error: "Boutique Chariow introuvable" }, { status: 404 });
  } else {
    // Reuse a non-connected store instead of creating a new row for every attempt.
    const { data: reusable } = await supabase
      .from("stores")
      .select("id")
      .eq("user_id", user.id)
      .eq("platform", "chariow")
      .eq("is_active", true)
      .neq("connection_status", "connected")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    existing = reusable ?? null;
  }

  if (!existing) {
    const { count } = await supabase
      .from("stores")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("is_active", true);
    // Le forfait Vendeo autorise jusqu'à 3 boutiques.
    const maxStores = await resolveUserMaxStores(supabase, user.id);
    if ((count ?? 0) >= maxStores) {
      return NextResponse.json({ error: `Ton abonnement autorise ${maxStores} boutiques maximum.` }, { status: 403 });
    }
  }

  let registerResponse: Response | null = null;
  let registrationBody: unknown = {};
  let dynamicClientId: string | null = null;
  try {
    registerResponse = await fetch("https://mcp.chariow.com/public/oauth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_name: "Vendeo",
        application_type: "web",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        scopes: ["store:mcp"],
        token_endpoint_auth_method: "none",
      }),
      cache: "no-store",
      // Sans délai maximum, une panne de Chariow pouvait laisser la requête pendre.
      signal: AbortSignal.timeout(15_000),
    });
    const responseBodyText = await registerResponse.text();
    registrationBody = parseRegistrationBody(responseBodyText);
    dynamicClientId = getRegistrationClientId(registrationBody);

    if (!registerResponse.ok || !dynamicClientId) {
      console.error("Chariow OAuth dynamic registration failed", {
        status: registerResponse.status,
        redirect_uri: redirectUri,
        response_body: redactRegistrationBody(registrationBody),
      });
    }
  } catch (registerError) {
    console.error("Chariow OAuth dynamic registration unreachable", {
      redirect_uri: redirectUri,
      error: registerError instanceof Error ? registerError.message : String(registerError),
    });
  }

  const staticClientId = process.env.CHARIOW_OAUTH_CLIENT_ID?.trim() || null;
  const acceptedDynamicClientId = registerResponse?.ok ? dynamicClientId : null;
  const oauthClientId = acceptedDynamicClientId ?? staticClientId;
  if (!acceptedDynamicClientId && staticClientId) {
    console.warn("Chariow OAuth using static client fallback", {
      status: registerResponse?.status ?? null,
      redirect_uri: redirectUri,
    });
  }

  if (!oauthClientId) {
    const status = registerResponse && registerResponse.status >= 400 && registerResponse.status < 500
      ? "refused"
      : "unavailable";
    const failed = NextResponse.redirect(new URL("/dashboard?chariow=failed", request.url));
    failed.cookies.set(STATUS_COOKIE, status, { path: "/", maxAge: 15 * 60, sameSite: "lax" });
    return failed;
  }

  const state = base64UrlEncode(crypto.randomBytes(32));
  const { codeVerifier, codeChallenge } = generatePkce();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  // Do not change an existing store's state until registration has succeeded or the static
  // client fallback is selected. A registration rejection must leave a working connection alone.
  let storeId = existing?.id ?? null;
  let createdNew = false;
  if (!storeId) {
    const { data: created, error: createErr } = await supabase
      .from("stores")
      .insert({
        user_id: user.id,
        platform: "chariow",
        store_name: "Chariow boutique",
        mcp_url: CHARIOW_MCP_URL,
        connection_status: "pending",
        connection_error: null,
        is_active: true,
      })
      .select("id")
      .single();
    if (createErr || !created?.id) {
      return NextResponse.json({ error: createErr?.message ?? "Impossible de préparer la boutique Chariow" }, { status: 500 });
    }
    storeId = created.id;
    createdNew = true;
  }

  const { error: attemptErr } = await supabase.from("oauth_connection_attempts").insert({
    user_id: user.id,
    platform: "chariow",
    store_id: storeId,
    state,
    code_verifier_encrypted: encryptSecret(codeVerifier),
    oauth_client_id: oauthClientId,
    expires_at: expiresAt.toISOString(),
  });
  if (attemptErr) {
    if (createdNew && storeId) {
      await supabase.from("stores").delete().eq("id", storeId).eq("user_id", user.id);
      invalidateUserStoreList(user.id);
    }
    return NextResponse.json({ error: "Impossible de préparer la connexion Chariow" }, { status: 500 });
  }

  if (!createdNew && storeId) {
    const { error: upErr } = await supabase
      .from("stores")
      .update({
        is_active: true,
        connection_status: "pending",
        connection_error: null,
        mcp_url: CHARIOW_MCP_URL,
      })
      .eq("id", storeId)
      .eq("user_id", user.id);
    if (upErr) {
      await supabase.from("oauth_connection_attempts").delete().eq("state", state).eq("user_id", user.id);
      return NextResponse.json({ error: upErr.message }, { status: 500 });
    }
  }
  invalidateUserStoreList(user.id);

  const url = new URL("https://mcp.chariow.com/public/oauth/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", oauthClientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "store:mcp");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");

  const authorizationResponse = NextResponse.redirect(url);
  authorizationResponse.cookies.set(STATUS_COOKIE, "", { path: "/", maxAge: 0, sameSite: "lax" });
  return authorizationResponse;
}
