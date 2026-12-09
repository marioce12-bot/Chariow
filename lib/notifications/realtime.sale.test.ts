import { describe, expect, it } from "vitest";
import { isSalePushOnly } from "./realtime";

describe("isSalePushOnly", () => {
  it("hides sale alerts from the bell only", () => {
    expect(isSalePushOnly({ kind: "chariow_sale" })).toBe(true);
    expect(isSalePushOnly({ kind: "shopify_sale" })).toBe(true);
    expect(isSalePushOnly({ kind: "admin" })).toBe(false);
    expect(isSalePushOnly(null)).toBe(false);
  });
});
