import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { HOLIDAY_THEME_KEY, normalizeHolidayTheme, resetHolidayThemeCache } from "@/lib/holiday-theme";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export async function GET() {
  const { admin, response } = await requireAdmin(["super_admin"]);
  if (!admin) return response ?? NextResponse.json({ error: "Accès super administrateur requis" }, { status: 403 });
  const { data, error } = await createAdminClient().from("platform_settings").select("value").eq("key", HOLIDAY_THEME_KEY).maybeSingle();
  if (error) return NextResponse.json({ error: "Impossible de charger le réglage" }, { status: 500 });
  return NextResponse.json({ enabled: normalizeHolidayTheme(data?.value) }, { headers: NO_STORE });
}

export async function PATCH(request: Request) {
  const { admin, response } = await requireAdmin(["super_admin"]);
  if (!admin) return response ?? NextResponse.json({ error: "Accès super administrateur requis" }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.enabled !== "boolean") return NextResponse.json({ error: "Réglage invalide" }, { status: 400 });
  const { error } = await createAdminClient().from("platform_settings").upsert({
    key: HOLIDAY_THEME_KEY,
    value: { enabled: body.enabled },
    description: "Interrupteur admin : thème de Noël (rouge/blanc, flocons) actif ou non.",
    updated_by: admin.id === "password-admin" ? null : admin.id,
  }, { onConflict: "key" });
  if (error) return NextResponse.json({ error: "Impossible d’enregistrer le réglage" }, { status: 500 });
  resetHolidayThemeCache();
  return NextResponse.json({ enabled: body.enabled }, { headers: NO_STORE });
}
