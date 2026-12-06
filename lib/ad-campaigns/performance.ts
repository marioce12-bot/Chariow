export type CampaignPerformance = { spend: number; impressions: number; clicks: number; purchases: number; currency: string; updated_at: string | null };

type Row = { entity_id: string; ad_account_id: string; spend: number | string | null; impressions: number | string | null; clicks: number | string | null; conversions?: number | string | null; updated_at: string | null };
type CampaignLike = { platform?: string | null; external_campaign_id?: string | null; meta_ad_account_id?: string | null };

const num = (value: unknown) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };

/** Cumule les lignes d'insights journalières d'une campagne (dépense, impressions, clics). */
export function sumInsightRows(rows: Array<Pick<Row, "spend" | "impressions" | "clicks" | "conversions" | "updated_at">>, currency = "USD"): CampaignPerformance {
  let updated: string | null = null;
  const total = rows.reduce((acc, row) => {
    if (row.updated_at && (!updated || row.updated_at > updated)) updated = row.updated_at;
    return { spend: acc.spend + num(row.spend), impressions: acc.impressions + num(row.impressions), clicks: acc.clicks + num(row.clicks), purchases: acc.purchases + num(row.conversions) };
  }, { spend: 0, impressions: 0, clicks: 0, purchases: 0 });
  return { ...total, spend: Math.round(total.spend * 100) / 100, currency, updated_at: updated };
}

/**
 * Ajoute `performance` (dépense cumulée depuis Meta) aux campagnes Meta déjà créées.
 * Lecture seule ; en cas d'erreur la liste est renvoyée telle quelle.
 */
export async function attachCampaignPerformance<T extends CampaignLike>(
  supabase: { from: (table: string) => any },
  userId: string,
  campaigns: T[],
): Promise<Array<T & { performance?: CampaignPerformance }>> {
  const metaCampaigns = campaigns.filter((c) => c.platform === "meta" && c.external_campaign_id && c.meta_ad_account_id);
  if (!metaCampaigns.length) return campaigns;
  const entityIds = Array.from(new Set(metaCampaigns.map((c) => String(c.external_campaign_id))));
  const accountIds = Array.from(new Set(metaCampaigns.map((c) => String(c.meta_ad_account_id))));
  try {
    const [{ data: accounts }, { data: rows }] = await Promise.all([
      supabase.from("meta_ad_accounts").select("id,currency").eq("user_id", userId).in("id", accountIds),
      supabase.from("meta_insights_daily").select("entity_id,ad_account_id,spend,impressions,clicks,conversions,updated_at").eq("level", "campaign").in("ad_account_id", accountIds).in("entity_id", entityIds),
    ]);
    const currencyByAccount = new Map<string, string>((accounts ?? []).map((a: { id: string; currency: string | null }) => [a.id, a.currency || "USD"]));
    const grouped = new Map<string, Row[]>();
    for (const row of (rows ?? []) as Row[]) {
      const key = `${row.ad_account_id}:${row.entity_id}`;
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }
    return campaigns.map((c) => {
      if (!(c.platform === "meta" && c.external_campaign_id && c.meta_ad_account_id)) return c;
      const list = grouped.get(`${c.meta_ad_account_id}:${c.external_campaign_id}`) ?? [];
      return { ...c, performance: sumInsightRows(list, currencyByAccount.get(String(c.meta_ad_account_id)) ?? "USD") };
    });
  } catch {
    return campaigns;
  }
}
