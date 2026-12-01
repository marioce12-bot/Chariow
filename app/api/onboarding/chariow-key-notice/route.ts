import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

const CUTOFF = Date.parse("2026-11-29T00:00:00.000Z");

function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST() {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const createdAt = typeof user.created_at === "string" ? Date.parse(user.created_at) : NaN;
  if (!Number.isFinite(createdAt) || createdAt >= CUTOFF) return privateJson({ show: false });

  const [{ data: profile, error: profileError }, { data: functionalStore, error: storeError }] = await Promise.all([
    supabase.from("profiles").select("chariow_api_key_notice_seen_at").eq("id", user.id).maybeSingle(),
    supabase.from("stores")
      .select("id")
      .eq("user_id", user.id)
      .eq("platform", "chariow")
      .eq("is_active", true)
      .eq("connection_status", "connected")
      .not("chariow_api_key_encrypted", "is", null)
      .limit(1)
      .maybeSingle(),
  ]);
  if (profileError || storeError) return privateJson({ code: "NOTICE_STATE_UNAVAILABLE", error: "Impossible de vérifier le message d’information." }, 500);
  if (profile?.chariow_api_key_notice_seen_at || functionalStore) return privateJson({ show: false });

  const { data: claimed, error: claimError } = await supabase
    .from("profiles")
    .update({ chariow_api_key_notice_seen_at: new Date().toISOString() })
    .eq("id", user.id)
    .is("chariow_api_key_notice_seen_at", null)
    .select("id")
    .maybeSingle();
  if (claimError) return privateJson({ code: "NOTICE_STATE_UNAVAILABLE", error: "Impossible d’enregistrer l’affichage du message." }, 500);
  return privateJson({ show: Boolean(claimed) });
}
