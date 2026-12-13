import { describe, expect, it } from "vitest";
import { normalizeStudioPaused } from "./availability";

describe("normalizeStudioPaused", () => {
  it("lit le booléen enregistré", () => {
    expect(normalizeStudioPaused({ paused: false })).toBe(false);
    expect(normalizeStudioPaused({ paused: true })).toBe(true);
  });
  it("reste en pause sans réglage valide", () => {
    for (const value of [null, undefined, {}, [], "x", { paused: "no" }]) expect(normalizeStudioPaused(value)).toBe(true);
  });
});
