import { describe, expect, it } from "vitest";
import { EXPANDED_CONTINENT_COUNTRIES, expandContinentCountries } from "@/lib/geo/continents";
import { isMetaCountryGroup, metaCountryGroupLabel } from "@/lib/ad-campaigns/geo";

describe("continents", () => {
  it("uses well-formed ISO codes without duplicates", () => {
    for (const codes of Object.values(EXPANDED_CONTINENT_COUNTRIES)) {
      expect(codes.filter((code) => !/^[A-Z]{2}$/.test(code))).toEqual([]);
      expect(new Set(codes).size).toBe(codes.length);
    }
  });
  it("accepts and labels the new zones", () => {
    for (const group of ["africa", "europe", "asia", "america", "oceania"]) expect(isMetaCountryGroup(group)).toBe(true);
    expect(metaCountryGroupLabel("asia", "fr")).toBe("Asie");
    expect(metaCountryGroupLabel("america", "fr")).toBe("Amérique");
    expect(metaCountryGroupLabel("oceania", "en")).toBe("Oceania");
    expect(isMetaCountryGroup("mars")).toBe(false);
  });
  it("expands only non-native continents", () => {
    expect(expandContinentCountries(["africa", "europe"])).toEqual([]);
    const codes = expandContinentCountries(["asia", "america"]);
    expect(codes).toContain("JP");
    expect(codes).toContain("BR");
    expect(codes).not.toContain("KP");
  });
});
