import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ request: vi.fn(), pages: vi.fn(), decrypt: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: mocks.decrypt }));
vi.mock("./api-client", () => ({ requestChariowApi: mocks.request, listChariowPages: mocks.pages }));
import { getChariowSnapshot, type ChariowRequestShared } from "./analytics";
import { chariowSaleRows } from "./sales-rows";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.decrypt.mockReturnValue("sk_rest_test_key");
  mocks.request.mockResolvedValue({ data: { id: "store_demo", name: "Shop", stats: { total_customers: 4 } } });
  mocks.pages.mockImplementation(async (_key: string, resource: string, params?: Record<string, unknown>) => {
    if (resource === "products") return { data: [{ id: "p1", name: "Product" }], coverage: { complete: true, pages: 1 } };
    return { data: [{ id: String(params?.from ?? "period"), status: "completed", amount: { value: 10, currency: "XOF" }, customer: { email: "private@example.com" } }], coverage: { complete: true, pages: 1 } };
  });
});

describe("Chariow REST bundled snapshots", () => {
  it("shares store and catalogue requests without sharing period sales", async () => {
    const shared: ChariowRequestShared = {};
    const store = { chariow_api_key_encrypted: "encrypted-api-key" };
    const [month, rolling] = await Promise.all([
      getChariowSnapshot(store, { from: "2026-10-01", to: "2026-10-31" }, shared),
      getChariowSnapshot(store, { from: "2026-10-02", to: "2026-10-31" }, shared),
    ]);
    expect(mocks.decrypt).toHaveBeenCalledWith("encrypted-api-key");
    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(mocks.request).toHaveBeenCalledWith("sk_rest_test_key", "/store");
    expect(mocks.pages.mock.calls.filter((call: unknown[]) => call[1] === "products")).toHaveLength(1);
    expect(mocks.pages.mock.calls.filter((call: unknown[]) => call[1] === "sales")).toHaveLength(2);
    expect(month.products).toEqual(rolling.products);
    expect(month.sales).not.toEqual(rolling.sales);
    expect(JSON.stringify(month.sales)).not.toContain("private@example.com");
    expect(month.coverage?.products).toMatchObject({ complete: true, fetched: 1, pages: 1, reason: null });
  });

  it("preserves net settlement fields for sync without exposing customer or settlement PII", async () => {
    const privateSale = {
      id: "sale-net",
      status: "paid",
      amount: { value: 100, currency: "XOF" },
      net_amount: { value: 95, currency: "XOF" },
      settlement: { amount: { value: 91, currency: "XOF" }, done_at: "2026-11-28T12:00:00Z", beneficiary_email: "private@example.com" },
      customer: { email: "buyer@example.com", phone: "+22960000000" },
    };
    mocks.pages.mockImplementation(async (_key: string, resource: string) => resource === "products"
      ? { data: [], coverage: { complete: true, pages: 1 } }
      : { data: [privateSale], coverage: { complete: true, pages: 1 } });

    const snapshot = await getChariowSnapshot({ chariow_api_key_encrypted: "encrypted-api-key" }, { fullHistory: true });
    const restSale = snapshot.sales.data[0] as Record<string, unknown>;
    const [persisted] = chariowSaleRows("store-1", [restSale], "user-1");

    expect(restSale).toMatchObject({ net_amount: { value: 95, currency: "XOF" }, settlement: { amount: { value: 91, currency: "XOF" }, done_at: "2026-11-28T12:00:00Z" } });
    expect(persisted.net_amount).toBe(91);
    expect(persisted.settlement_done).toBe(true);
    expect(JSON.stringify([restSale, persisted.raw_payload])).not.toMatch(/private@example|buyer@example|60000000|beneficiary_email|customer/);
  });
});
