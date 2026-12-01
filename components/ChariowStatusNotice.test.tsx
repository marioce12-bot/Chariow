import { describe, expect, it } from "vitest";
import { getChariowNoticeMessage, shouldShowExpiredChariowNotice } from "./ChariowStatusNotice";

describe("ChariowStatusNotice", () => {
  it("shows the exact French message for an unreachable Chariow service", () => {
    expect(getChariowNoticeMessage("unavailable", "fr").title).toBe("Chariow est injoignable");
  });

  it("shows the exact French message for a temporarily refused connection", () => {
    expect(getChariowNoticeMessage("refused", "fr").title).toBe("La connexion Chariow est momentanément refusée, nous sommes prévenus");
  });

  it("shows distinct English messages for unreachable and refused states", () => {
    expect(getChariowNoticeMessage("unavailable", "en").title).toBe("Chariow cannot be reached");
    expect(getChariowNoticeMessage("refused", "en").title).toContain("temporarily refused");
  });

  it("does not show an expired notice when a Chariow store is connected", () => {
    expect(shouldShowExpiredChariowNotice([
      { id: "store-1", platform: "chariow", connection_status: "connected", has_api_key: true },
    ])).toBe(false);
  });

  it("does not show an expired notice when another Chariow store remains connected", () => {
    expect(shouldShowExpiredChariowNotice([
      { id: "store-1", platform: "chariow", connection_status: "expired" },
      { id: "store-2", platform: "chariow", connection_status: "connected", has_api_key: true },
    ])).toBe(false);
  });

  it("shows an expired notice when the account has Chariow stores but none is connected", () => {
    expect(shouldShowExpiredChariowNotice([
      { id: "store-1", platform: "chariow", connection_status: "expired" },
    ])).toBe(true);
  });

  it("does not show a stale Chariow notice when no Chariow store exists", () => {
    expect(shouldShowExpiredChariowNotice([
      { id: "store-1", platform: "shopify", connection_status: "connected" },
    ])).toBe(false);
  });
});
