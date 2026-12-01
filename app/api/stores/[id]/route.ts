import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { invalidateUserStoreList } from "@/lib/shop/cache";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, user, response } = await requireUser();
  if (!user) return response;
  const { id } = await params;
  const { data: owned } = await supabase.from("stores").select("id,platform").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (owned?.platform === "shopify") {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const { error: credentialsError } = await createAdminClient().from("shopify_connections").delete().eq("store_id", id).eq("user_id", user.id);
    if (credentialsError) return NextResponse.json({ error: "Impossible de supprimer les identifiants Shopify" }, { status: 500 });
  }
  const { data: deactivated, error } = await supabase.from("stores").update({
    is_active: false,
    access_token_encrypted: null,
    refresh_token_encrypted: null,
    chariow_api_key_encrypted: null,
    token_type: null,
    token_expires_at: null,
    connected_scopes: null,
    chariow_store_id: null,
    connection_status: "revoked",
    connection_error: null,
  }).eq("id", id).eq("user_id", user.id).select("id").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!deactivated) return NextResponse.json({ error: "Boutique introuvable ou déjà supprimée." }, { status: 404 });
  invalidateUserStoreList(user.id);
  return NextResponse.json({ success: true });
}
