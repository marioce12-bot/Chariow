import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { searchMetaLocales } from "@/lib/meta/api";
import { metaLanguageSearchTerm } from "@/lib/ad-campaigns/meta-targeting";

export async function GET(request: Request) {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const url = new URL(request.url);
  // Meta cherche les langues par leur nom anglais : « français » est converti en « French ».
  const query = metaLanguageSearchTerm(url.searchParams.get("q")?.trim() ?? "");
  const accountId = url.searchParams.get("account_id");
  if (query.length < 2) return NextResponse.json({ results: [] });

  let accountsQuery = supabase.from("meta_ad_accounts")
    .select("id,access_token_encrypted")
    .eq("user_id", user.id)
    .eq("is_active", true);
  if (accountId) accountsQuery = accountsQuery.eq("id", accountId);
  const { data: account } = await accountsQuery.limit(1).maybeSingle();
  if (!account) return NextResponse.json({ results: [], error: "NO_ACTIVE_ACCOUNT" });

  try {
    const results = await searchMetaLocales(query, decryptSecret(account.access_token_encrypted));
    return NextResponse.json({ results });
  } catch (error) {
    // L’erreur est renvoyée à l’interface (au lieu d’un faux « aucune langue ») et journalisée pour le diagnostic.
    const message = error instanceof Error ? error.message.slice(0, 300) : "Recherche de langues Meta indisponible";
    console.error("meta locale-search failed", { query, message });
    return NextResponse.json({ results: [], error: message });
  }
}
