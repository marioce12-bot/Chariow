import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { STUDIO_AVAILABILITY_KEY, normalizeStudioPaused } from "@/lib/studio/availability";
import { resetStudioPausedCache } from "@/lib/studio/availability-server";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export async function GET() {
  const { admin, response } = await requireAdmin(["super_admin"]);
  if (!admin) return response ?? NextResponse.json({ error: "Accès super administrateur requis" }, { status: 403 });
  const { data, error } = await createAdminClient().from("platform_settings").select("value").eq("key", STUDIO_AVAILABILITY_KEY).maybeSingle();
  if (error) return NextResponse.json({ error: "Impossible de charger le réglage" }, { status: 500 });
  return NextResponse.json({ paused: normalizeStudioPaused(data?.value) }, { headers: NO_STORE });
}

export async function PATCH(request: Request) {
  const { admin, response } = await requireAdmin(["super_admin"]);
  if (!admin) return response ?? NextResponse.json({ error: "Accès super administrateur requis" }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.paused !== "boolean") return NextResponse.json({ error: "Réglage invalide" }, { status: 400 });
  const { error } = await createAdminClient().from("platform_settings").upsert({
    key: STUDIO_AVAILABILITY_KEY,
    value: { paused: body.paused },
    description: "Interrupteur admin : met en pause (true) ou réactive (false) les formats du Studio.",
    updated_by: admin.id === "password-admin" ? null : admin.id,
  }, { onConflict: "key" });
  if (error) return NextResponse.json({ error: "Impossible d’enregistrer le réglage" }, { status: 500 });
  resetStudioPausedCache();
  return NextResponse.json({ paused: body.paused }, { headers: NO_STORE });
}
