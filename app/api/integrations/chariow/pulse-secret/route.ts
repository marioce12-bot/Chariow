import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptSecret } from "@/lib/crypto";
import { validPulseSecret } from "@/lib/chariow/pulse-secret";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/** Enregistre (ou retire avec pulseSecret = null) le secret du Pulse d'une boutique Chariow du vendeur connecté. */
export async function POST(request: Request) {
  const { user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const body = await request.json().catch(() => null);
  const storeId = typeof body?.storeId === "string" ? body.storeId : "";
  const remove = body?.pulseSecret === null;
  const secret = typeof body?.pulseSecret === "string" ? body.pulseSecret.trim() : "";
  if (!storeId || (!remove && !validPulseSecret(secret))) {
    return NextResponse.json({ code: "INVALID_PULSE_SECRET", error: "Le secret du Pulse doit commencer par whsec_." }, { status: 400, headers: NO_STORE });
  }
  let encrypted: string | null = null;
  if (!remove) {
    try { encrypted = encryptSecret(secret); }
    catch { return NextResponse.json({ code: "ENCRYPTION_UNAVAILABLE", error: "La connexion sécurisée est momentanément indisponible." }, { status: 500, headers: NO_STORE }); }
  }
  // Le filtre user_id garantit qu'on ne modifie que ses propres boutiques.
  const { data, error } = await createAdminClient().from("stores").update({ chariow_pulse_secret_encrypted: encrypted, updated_at: new Date().toISOString() })
    .eq("id", storeId).eq("user_id", user.id).eq("platform", "chariow").select("id").maybeSingle();
  if (error) return NextResponse.json({ error: "Impossible d’enregistrer le secret." }, { status: 500, headers: NO_STORE });
  if (!data) return NextResponse.json({ code: "STORE_NOT_FOUND", error: "Boutique introuvable." }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ pulse_configured: !remove }, { headers: NO_STORE });
}
