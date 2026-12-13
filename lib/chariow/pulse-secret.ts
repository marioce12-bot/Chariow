import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "@/lib/crypto";
import { verifyChariowSignature } from "@/lib/attribution-server";

const PULSE_SECRET_PATTERN = /^whsec_[A-Za-z0-9_\-+/=]{8,256}$/;

/** Le secret d'un Pulse Chariow commence par whsec_. */
export function validPulseSecret(value: unknown): value is string {
  return typeof value === "string" && PULSE_SECRET_PATTERN.test(value.trim());
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Identifiants de boutique lus dans un Pulse (non fiables tant que la signature n'est pas vérifiée). */
export function pulseStoreRef(event: Record<string, unknown>) {
  const sale = record(event.data ?? event.payload ?? event.sale ?? event);
  const metadata = record(sale.custom_metadata ?? sale.metadata);
  const internalStoreId = String(metadata.store_id ?? "") || null;
  const nativeStoreId = String(sale.store_id ?? record(sale.store).id ?? event.store_id ?? "") || null;
  return { internalStoreId, nativeStoreId };
}

/**
 * Vérifie la signature avec le secret du Pulse de la boutique visée par l'événement.
 * Aucune donnée n'est écrite : la boutique n'est lue que pour récupérer son secret chiffré.
 */
export async function verifyStorePulseSignature(supabase: SupabaseClient, rawBody: string, signature: string | null, event: Record<string, unknown>) {
  if (!signature) return false;
  const { internalStoreId, nativeStoreId } = pulseStoreRef(event);
  if (!internalStoreId && !nativeStoreId) return false;
  const { data, error } = await supabase.from("stores").select("chariow_pulse_secret_encrypted,chariow_store_id")
    .eq("platform", "chariow").eq("is_active", true).in("connection_status", ["connected", "expired"])
    .eq(internalStoreId ? "id" : "chariow_store_id", internalStoreId ?? nativeStoreId!)
    .maybeSingle();
  if (error || !data?.chariow_pulse_secret_encrypted) return false;
  if (nativeStoreId && data.chariow_store_id && nativeStoreId !== data.chariow_store_id) return false;
  try {
    return verifyChariowSignature(rawBody, signature, decryptSecret(data.chariow_pulse_secret_encrypted));
  } catch {
    return false;
  }
}
