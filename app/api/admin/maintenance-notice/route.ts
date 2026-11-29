import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  MAINTENANCE_NOTICE_CACHE_TAG,
  MAINTENANCE_NOTICE_KEY,
  MAINTENANCE_NOTICE_MAX_LENGTH,
  normalizeMaintenanceNotice,
} from "@/lib/maintenance-notice";

export const dynamic = "force-dynamic";

export async function GET() {
  const { admin, response } = await requireAdmin(["super_admin"]);
  if (!admin) return response ?? NextResponse.json({ error: "Accès super administrateur requis" }, { status: 403 });
  const { data, error } = await createAdminClient()
    .from("platform_settings")
    .select("value")
    .eq("key", MAINTENANCE_NOTICE_KEY)
    .maybeSingle();
  if (error) {
    console.error("Admin maintenance notice read failed", { code: error.code ?? "unknown" });
    return NextResponse.json({ error: "Impossible de charger le réglage" }, { status: 500 });
  }
  return NextResponse.json({ notice: normalizeMaintenanceNotice(data?.value) }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function PATCH(request: Request) {
  const { admin, response } = await requireAdmin(["super_admin"]);
  if (!admin) return response ?? NextResponse.json({ error: "Accès super administrateur requis" }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (
    !body || typeof body.enabled !== "boolean"
    || typeof body.message_fr !== "string" || typeof body.message_en !== "string"
    || !body.message_fr.trim() || !body.message_en.trim()
    || body.message_fr.length > MAINTENANCE_NOTICE_MAX_LENGTH
    || body.message_en.length > MAINTENANCE_NOTICE_MAX_LENGTH
  ) {
    return NextResponse.json({ error: "Réglage invalide" }, { status: 400 });
  }
  const notice = {
    enabled: body.enabled,
    message_fr: body.message_fr,
    message_en: body.message_en,
  };
  const updatedBy = admin.id === "password-admin" ? null : admin.id;
  const { error } = await createAdminClient()
    .from("platform_settings")
    .upsert({
      key: MAINTENANCE_NOTICE_KEY,
      value: notice,
      description: "Bandeau public d’information sur la maintenance Chariow.",
      updated_by: updatedBy,
    }, { onConflict: "key" });
  if (error) {
    console.error("Admin maintenance notice update failed", { code: error.code ?? "unknown" });
    return NextResponse.json({ error: "Impossible d’enregistrer le réglage" }, { status: 500 });
  }
  revalidateTag(MAINTENANCE_NOTICE_CACHE_TAG);
  return NextResponse.json({ notice }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
