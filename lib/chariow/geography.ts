import { decryptSecret } from "@/lib/crypto";
import { listChariowPages } from "./api-client";
import { isConfirmedChariowSaleStatus } from "./sales";
type UnknownRecord = Record<string, unknown>;
type GeographyStore = { chariow_api_key_encrypted: string | null };
export type GeographyPeriod = { from: string; to: string };
export type GeographyAnalytics = {
  period: GeographyPeriod;
  visitsByLocation: { location: string; visits: number | null }[] | null;
  salesByCountry: { country: string; sales: number | null; revenue: number | null; currency: string | null }[] | null;
  conversionByCountry: { country: string; visits: number | null; sales: number | null; rate: number | null }[] | null;
};
function record(value: unknown): UnknownRecord { return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {}; }
function numeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}
function countryName(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  const row = record(value);
  for (const key of ["name", "label", "code", "country_code", "value"]) {
    if (typeof row[key] === "string" && (row[key] as string).trim()) return (row[key] as string).trim();
  }
  return null;
}
function saleAmount(value: unknown): { value: number | null; currency: string | null } {
  const amount = record(value);
  return {
    value: numeric(amount.value ?? value),
    currency: typeof amount.currency === "string" && amount.currency.trim() ? amount.currency.trim().toUpperCase() : null,
  };
}
function aggregateSalesByCountry(rows: unknown[]): GeographyAnalytics["salesByCountry"] {
  const grouped = new Map<string, { sales: number; byCurrency: Map<string, number>; unknownRevenue: boolean }>();
  for (const raw of rows) {
    const sale = record(raw);
    // The buyer/customer/address fields are deliberately never inspected. Geography uses only sale.country.
    const country = countryName(sale.country);
    if (!country || !isConfirmedChariowSaleStatus(sale.status ?? sale.state)) continue;
    let aggregate = grouped.get(country);
    if (!aggregate) {
      aggregate = { sales: 0, byCurrency: new Map(), unknownRevenue: false };
      grouped.set(country, aggregate);
    }
    aggregate.sales += 1;
    const amount = saleAmount(sale.amount);
    const currency = amount.currency ?? (typeof sale.currency === "string" ? sale.currency.trim().toUpperCase() : null);
    if (amount.value === null || !currency) aggregate.unknownRevenue = true;
    else aggregate.byCurrency.set(currency, (aggregate.byCurrency.get(currency) ?? 0) + amount.value);
  }
  return [...grouped.entries()].map(([country, aggregate]) => {
    const currencies = [...aggregate.byCurrency.entries()];
    const singleCurrency = currencies.length === 1 && !aggregate.unknownRevenue;
    return {
      country,
      sales: aggregate.sales,
      revenue: singleCurrency ? Math.round(currencies[0][1] * 100) / 100 : null,
      currency: singleCurrency ? currencies[0][0] : null,
    };
  });
}
/** Unknown payload shapes stay unavailable; absent metrics are never inferred. */
export function normalizeGeographyAnalytics(payloads: { visits: unknown; sales: unknown; conversions: unknown }, period: GeographyPeriod): GeographyAnalytics {
  return {
    period,
    visitsByLocation: payloads.visits === null ? null : [],
    salesByCountry: payloads.sales === null ? null : aggregateSalesByCountry(Array.isArray(payloads.sales) ? payloads.sales : []),
    conversionByCountry: payloads.conversions === null ? null : [],
  };
}
export async function getChariowGeography(store: GeographyStore, period: GeographyPeriod): Promise<GeographyAnalytics> {
  if (!store.chariow_api_key_encrypted) throw new Error("Reconnecte ta boutique avec une nouvelle clé");
  const apiKey = decryptSecret(store.chariow_api_key_encrypted);
  const result = await listChariowPages(apiKey, "sales", { from: period.from, to: period.to });
  if (!result.coverage.complete) throw new Error(result.coverage.reason ?? "Couverture des ventes Chariow incomplète");
  // PII-bearing REST rows exist only in memory and are immediately reduced to country aggregates.
  return { period, visitsByLocation: null, salesByCountry: aggregateSalesByCountry(result.data), conversionByCountry: null };
}
