import { describe, expect, it } from "vitest";
import { normalizeGeographyAnalytics } from "./geography";
const period = { from: "2026-10-01", to: "2026-10-24" };

describe("Chariow REST geographic analytics normalization", () => {
  it("aggregates confirmed sales by explicit sale country and currency", () => {
    const result = normalizeGeographyAnalytics({
      visits: null,
      sales: [
        { country: "BJ", status: "completed", amount: { value: 100, currency: "XOF" } },
        { country: "BJ", status: "paid", amount: { value: 50, currency: "XOF" } },
        { country: "TG", status: "refunded", amount: { value: 200, currency: "XOF" } },
      ],
      conversions: null,
    }, period);
    expect(result).toEqual({
      period,
      visitsByLocation: null,
      salesByCountry: [{ country: "BJ", sales: 2, revenue: 150, currency: "XOF" }],
      conversionByCountry: null,
    });
  });

  it("distinguishes unavailable sales from a known empty sales list", () => {
    expect(normalizeGeographyAnalytics({ visits: null, sales: null, conversions: null }, period).salesByCountry).toBeNull();
    expect(normalizeGeographyAnalytics({ visits: null, sales: [], conversions: null }, period).salesByCountry).toEqual([]);
  });

  it("does not infer a country from phone, customer, or shipping fields", () => {
    const result = normalizeGeographyAnalytics({
      visits: { locations: [{ location: "Cotonou", visits: 2 }] },
      sales: [{ status: "completed", customer: { country: "BJ", phone: "+229" }, shipping_address: { country: "BJ" } }],
      conversions: { by_country: [{ country: "BJ", conversions: 1 }] },
    }, period);
    expect(result.visitsByLocation).toEqual([]);
    expect(result.salesByCountry).toEqual([]);
    expect(result.conversionByCountry).toEqual([]);
  });
});
