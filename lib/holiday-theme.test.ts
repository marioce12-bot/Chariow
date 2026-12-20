import { describe, expect, it } from "vitest";
import { normalizeHolidayTheme } from "./holiday-theme";

describe("normalizeHolidayTheme", () => {
  it("lit le réglage enregistré", () => {
    expect(normalizeHolidayTheme({ enabled: false })).toBe(false);
    expect(normalizeHolidayTheme({ enabled: true })).toBe(true);
  });
  it("reste actif sans réglage valide", () => {
    for (const value of [null, undefined, {}, [], "x", { enabled: "non" }]) expect(normalizeHolidayTheme(value)).toBe(true);
  });
});
