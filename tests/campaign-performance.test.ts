import { describe, expect, it } from "vitest";
import { attachCampaignPerformance, sumInsightRows } from "@/lib/ad-campaigns/performance";

describe("sumInsightRows", () => {
  it("adds daily rows and keeps the latest sync time", () => {
    const total = sumInsightRows([
      { spend: "1.10", impressions: 100, clicks: 3, conversions: 1, updated_at: "2026-12-05T10:00:00Z" },
      { spend: 2.295, impressions: "50", clicks: null, conversions: "2", updated_at: "2026-12-06T09:00:00Z" },
    ], "USD");
    expect(total).toEqual({ spend: 3.4, impressions: 150, clicks: 3, purchases: 3, currency: "USD", updated_at: "2026-12-06T09:00:00Z" });
  });
  it("returns zeros when there is no data", () => {
    expect(sumInsightRows([], "XOF").spend).toBe(0);
  });
});

describe("attachCampaignPerformance", () => {
  const tables: Record<string, unknown[]> = {
    meta_ad_accounts: [{ id: "acc", currency: "EUR" }],
    meta_insights_daily: [
      { entity_id: "c1", ad_account_id: "acc", spend: 4, impressions: 10, clicks: 1, updated_at: "2026-12-06T00:00:00Z" },
      { entity_id: "c1", ad_account_id: "acc", spend: 1.5, impressions: 5, clicks: 0, updated_at: "2026-12-05T00:00:00Z" },
    ],
  };
  const chain = (rows: unknown[]) => { const q: any = { select: () => q, eq: () => q, in: () => q, then: (r: (v: unknown) => void) => r({ data: rows }) }; return q; };
  const supabase = { from: (table: string) => chain(tables[table] ?? []) };

  it("adds spend to Meta campaigns only", async () => {
    const result = await attachCampaignPerformance(supabase, "u", [
      { platform: "meta", external_campaign_id: "c1", meta_ad_account_id: "acc" },
      { platform: "tiktok", external_campaign_id: "t1", meta_ad_account_id: null },
    ]);
    expect(result[0].performance).toMatchObject({ spend: 5.5, impressions: 15, clicks: 1, currency: "EUR" });
    expect(result[1].performance).toBeUndefined();
  });
});
