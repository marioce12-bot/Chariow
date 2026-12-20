import { createAdminClient } from "@/lib/supabase/admin";

export const HOLIDAY_THEME_KEY = "holiday_theme";

/** Sans réglage enregistré, le thème de Noël est actif ; l'admin peut le couper à tout moment. */
export function normalizeHolidayTheme(value: unknown): boolean {
  const enabled = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).enabled : undefined;
  return typeof enabled === "boolean" ? enabled : true;
}

const CACHE_MS = 30_000;
let cached: { enabled: boolean; expiresAt: number } | null = null;
export function resetHolidayThemeCache() { cached = null; }

export async function isHolidayThemeEnabled(): Promise<boolean> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.enabled;
  let enabled = true;
  try {
    const { data, error } = await createAdminClient().from("platform_settings").select("value").eq("key", HOLIDAY_THEME_KEY).maybeSingle();
    enabled = error ? false : normalizeHolidayTheme(data?.value);
  } catch { enabled = false; }
  cached = { enabled, expiresAt: now + CACHE_MS };
  return enabled;
}
