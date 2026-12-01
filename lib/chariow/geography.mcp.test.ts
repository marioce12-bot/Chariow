import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ decrypt: vi.fn(), pages: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: mocks.decrypt }));
vi.mock("./api-client", () => ({ listChariowPages: mocks.pages }));
import { getChariowGeography } from "./geography";

const period = { from: "2026-10-01", to: "2026-10-24" };

describe("getChariowGeography REST contract", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.decrypt.mockReturnValue("sk_rest_test_key");
    mocks.pages.mockResolvedValue({
      data: [
        { id: "sale-1", status: "completed", country: { name: "Benin", code: "BJ" }, amount: { value: 100, currency: "XOF" }, customer: { email: "private@example.com" }, shipping_address: { country: "BJ", phone: "+22900000000" } },
        { id: "sale-2", status: "paid", country: "Benin", amount: { value: 50, currency: "XOF" }, customer: { email: "another@example.com" } },
        { id: "sale-3", status: "refunded", country: "Togo", amount: { value: 30, currency: "XOF" } },
        { id: "sale-4", status: "completed", shipping_address: { country: "Togo" }, amount: { value: 20, currency: "XOF" } },
      ],
      coverage: { complete: true, pages: 1 },
    });
  });

  it("fetches all sales through REST and returns only server-side country aggregates", async () => {
    const result = await getChariowGeography({ chariow_api_key_encrypted: "encrypted-key" }, period);
    expect(mocks.decrypt).toHaveBeenCalledWith("encrypted-key");
    expect(mocks.pages).toHaveBeenCalledWith("sk_rest_test_key", "sales", period);
    expect(result).toEqual({ period, visitsByLocation: null, salesByCountry: [{ country: "Benin", sales: 2, revenue: 150, currency: "XOF" }], conversionByCountry: null });
    expect(JSON.stringify(result)).not.toContain("private@example.com");
    expect(JSON.stringify(result)).not.toContain("+22900000000");
  });

  it("rejects an incomplete sales collection rather than returning partial geography", async () => {
    mocks.pages.mockResolvedValue({ data: [{ status: "completed", country: "BJ" }], coverage: { complete: false, pages: 1, reason: "cursor missing" } });
    await expect(getChariowGeography({ chariow_api_key_encrypted: "encrypted-key" }, period)).rejects.toThrow("cursor missing");
  });

  it("requires a usable API-key connection", async () => {
    await expect(getChariowGeography({ chariow_api_key_encrypted: null }, period)).rejects.toThrow("Reconnecte ta boutique avec une nouvelle clé");
    expect(mocks.pages).not.toHaveBeenCalled();
  });
});
