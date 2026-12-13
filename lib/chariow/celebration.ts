import { createAdminClient } from "@/lib/supabase/admin";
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
/**
 * Candidats de célébration lus dans les ventes déjà reçues par Pulse (table chariow_sales).
 * Aucun appel à l'API Chariow : la vérification peut se faire à chaque retour sur l'onglet sans consommer le quota du vendeur.
 */
export async function fetchCelebrationSales(
  store: { id: string },
  opts?: { from?: string; to?: string },
) {
  const supabase = createAdminClient();
  let query = supabase.from("chariow_sales").select("chariow_sale_id,status,occurred_at").eq("store_id", store.id).not("occurred_at", "is", null);
  if (opts?.from) query = query.gte("occurred_at", `${opts.from}T00:00:00Z`);
  if (opts?.to) query = query.lte("occurred_at", `${opts.to}T23:59:59.999Z`);
  const { data, error } = await query.order("occurred_at", { ascending: false }).limit(500);
  if (error) throw new Error("Lecture des ventes impossible");
  return confirmedCandidates((data ?? []).map((row: { chariow_sale_id: string; status: string; occurred_at: string }) => ({ id: row.chariow_sale_id, status: row.status, created_at: row.occurred_at })));
}
