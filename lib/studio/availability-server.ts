import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { STUDIO_AVAILABILITY_KEY, normalizeStudioPaused } from "./availability";

const CACHE_MS = 15_000;
let cached: { paused: boolean; expiresAt: number } | null = null;

export function resetStudioPausedCache() { cached = null; }

/** Vrai quand l'admin a mis le Studio en pause. En cas d'erreur de lecture, le Studio reste fermé. */
export async function isStudioPaused(): Promise<boolean> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.paused;
  let paused = true;
  try {
    const { data, error } = await createAdminClient().from("platform_settings").select("value").eq("key", STUDIO_AVAILABILITY_KEY).maybeSingle();
    paused = error ? true : normalizeStudioPaused(data?.value);
  } catch { paused = true; }
  cached = { paused, expiresAt: now + CACHE_MS };
  return paused;
}

/** À appeler au début des routes de génération : renvoie une réponse 503 si le Studio est en pause. */
export async function studioPausedResponse(): Promise<NextResponse | null> {
  if (!(await isStudioPaused())) return null;
  return NextResponse.json({ error: "Le Studio est momentanément indisponible. Il sera de nouveau disponible très bientôt.", code: "studio_paused" }, { status: 503 });
}
