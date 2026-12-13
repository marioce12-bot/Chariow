import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: [] as any[], calls: [] as any[], apiCalls: 0 }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (table: string) => {
  const q: any = { select: () => q, eq: (...a: any[]) => { m.calls.push(["eq", ...a]); return q; }, not: () => q, gte: (...a: any[]) => { m.calls.push(["gte", ...a]); return q; }, lte: (...a: any[]) => { m.calls.push(["lte", ...a]); return q; }, order: () => q, limit: async () => ({ data: m.rows, error: null }) };
  m.calls.push(["from", table]); return q;
} }) }));
vi.mock("./api-client", () => ({ listChariowPages: () => { m.apiCalls++; throw new Error("no API call expected"); } }));
import { fetchCelebrationSales } from "./celebration";

beforeEach(() => { m.rows = []; m.calls = []; m.apiCalls = 0; });

describe("fetchCelebrationSales (lecture des Pulses en base)", () => {
  it("ne contacte pas l'API Chariow et ne garde que les ventes confirmées", async () => {
    m.rows = [
      { chariow_sale_id: "a", status: "completed", occurred_at: "2026-10-19T10:00:00Z" },
      { chariow_sale_id: "b", status: "refunded", occurred_at: "2026-10-19T10:05:00Z" },
    ];
    const result = await fetchCelebrationSales({ id: "store-1" }, { from: "2026-10-19", to: "2026-10-19" });
    expect(result.map((x) => x.id)).toEqual(["a"]);
    expect(m.apiCalls).toBe(0);
    expect(m.calls).toContainEqual(["from", "chariow_sales"]);
    expect(m.calls).toContainEqual(["eq", "store_id", "store-1"]);
  });
});
