import { decryptSecret } from "@/lib/crypto";
import { listChariowPages } from "./api-client";
import { isConfirmedChariowSaleStatus } from "./sales";
export type SaleCandidate = { id: string; occurred_at: string };
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
export function confirmedCandidates(rows: unknown[], now = Date.now()): SaleCandidate[] {
  const out: SaleCandidate[] = [];
  for (const raw of rows) {
    const sale = obj(raw);
    const id = sale.id ?? sale.sale_id ?? sale.order_id ?? sale.uuid;
    const date = sale.created_at ?? sale.createdAt ?? sale.paid_at ?? sale.completed_at ?? sale.settled_at;
    const timestamp = typeof date === "string" || typeof date === "number" ? new Date(date).getTime() : NaN;
    if (isConfirmedChariowSaleStatus(sale.status) && id != null && String(id).trim() && Number.isFinite(timestamp) && timestamp <= now) {
      out.push({ id: String(id), occurred_at: new Date(timestamp).toISOString() });
    }
  }
  return out;
}
export async function fetchCelebrationSales(
  store: { chariow_api_key_encrypted: string | null },
  opts?: { from?: string; to?: string },
) {
  if (!store.chariow_api_key_encrypted) throw new Error("Reconnecte ta boutique avec une nouvelle clé");
  const apiKey = decryptSecret(store.chariow_api_key_encrypted);
  const result = await listChariowPages(apiKey, "sales", { from: opts?.from, to: opts?.to });
  if (!result.coverage.complete) throw new Error("Couverture des ventes Chariow incomplète");
  // Only the minimal id/time candidates leave memory; no customer fields are read or persisted.
  return confirmedCandidates(result.data);
}
