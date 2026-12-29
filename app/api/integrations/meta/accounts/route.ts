import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { fetchMetaAccounts } from "@/lib/meta/api";
import { isMetaReconnectRequired } from "@/lib/meta/connection-state";

export async function GET(request: Request) {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  // Les noms de compte sont figés à la connexion : un compte renommé chez Meta gardait son ancien nom
  // dans Vendeo jusqu'à une reconnexion. Avec ?refresh=1 (ouverture d'un assistant de lancement), on
  // relit les noms/devises chez Meta (1 appel par connexion) ; en cas d'échec on garde les valeurs stockées.
  if (new URL(request.url).searchParams.get("refresh") === "1") {
    await refreshMetaAccountNames(supabase, user.id).catch(() => undefined);
  }
  const { data, error } = await supabase.from("meta_ad_accounts").select("id,meta_account_id,name,currency,last_synced_at,is_active,account_status,is_selected,last_backfill_at,backfill_status,backfill_next_from,last_sync_error").eq("user_id", user.id).eq("is_active", true).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const accounts = (data ?? []).map((account) => ({
    ...account,
    needs_reconnect: isMetaReconnectRequired(account.last_sync_error),
  }));
  return NextResponse.json({ accounts });
}

async function refreshMetaAccountNames(supabase: any, userId: string) {
  const { data: rows } = await supabase
    .from("meta_ad_accounts")
    .select("id,meta_integration_id,meta_account_id,name,currency,access_token_encrypted,token_expires_at,is_active")
    .eq("user_id", userId);
  // Comptes déjà connus (même déconnectés volontairement : on ne les ré-ajoute pas).
  const knownAccountIds = new Set((rows ?? []).map((row: any) => String(row.meta_account_id)));
  const byIntegration = new Map<string, any[]>();
  for (const row of rows ?? []) {
    if (!row.is_active || !row.meta_integration_id || !row.access_token_encrypted) continue;
    byIntegration.set(row.meta_integration_id, [...(byIntegration.get(row.meta_integration_id) ?? []), row]);
  }
  await Promise.all([...byIntegration.values()].map(async (group) => {
    let remote: Array<Record<string, unknown>>;
    try { remote = await fetchMetaAccounts(decryptSecret(group[0].access_token_encrypted)); } catch { return; }
    // Compte créé chez Meta après la connexion : on l'ajoute sans exiger de reconnexion.
    for (const account of remote) {
      const cleanId = String(account.id ?? "").replace(/^act_/, "");
      if (!cleanId || knownAccountIds.has(cleanId)) continue;
      knownAccountIds.add(cleanId);
      await supabase.from("meta_ad_accounts").upsert({
        user_id: userId,
        meta_integration_id: group[0].meta_integration_id,
        meta_account_id: cleanId,
        name: typeof account.name === "string" && account.name.trim() ? account.name.trim() : `Compte ${cleanId}`,
        currency: typeof account.currency === "string" && account.currency ? account.currency : "XOF",
        access_token_encrypted: group[0].access_token_encrypted,
        token_expires_at: group[0].token_expires_at ?? null,
        is_active: true,
        is_selected: true,
        last_sync_error: null,
      }, { onConflict: "user_id,meta_account_id" });
    }
    for (const row of group) {
      const match = remote.find((account) => String(account.id ?? "").replace(/^act_/, "") === row.meta_account_id);
      if (!match) continue;
      const name = typeof match.name === "string" && match.name.trim() ? match.name.trim() : null;
      const currency = typeof match.currency === "string" && match.currency ? match.currency : null;
      const patch: Record<string, string> = {};
      if (name && name !== row.name) patch.name = name;
      if (currency && currency !== row.currency) patch.currency = currency;
      if (Object.keys(patch).length) await supabase.from("meta_ad_accounts").update(patch).eq("id", row.id).eq("user_id", userId);
    }
  }));
}
