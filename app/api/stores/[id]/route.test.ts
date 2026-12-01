import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ requireUser: vi.fn(), invalidate: vi.fn(), updateValues: null as unknown, tables: [] as string[], updateMatched: true }));
vi.mock("@/lib/auth", () => ({ requireUser: m.requireUser }));
vi.mock("@/lib/shop/cache", () => ({ invalidateUserStoreList: m.invalidate }));
import { DELETE } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  m.updateValues = null;
  m.tables = [];
  m.updateMatched = true;
  let call = 0;
  const adminQuery: any = {
    select: vi.fn(() => adminQuery),
    eq: vi.fn(() => adminQuery),
    maybeSingle: vi.fn(async () => ({ data: { id: "store-1", platform: "chariow" }, error: null })),
  };
  const updateQuery: any = {
    update: vi.fn((values: unknown) => { m.updateValues = values; return updateQuery; }),
    eq: vi.fn(() => updateQuery),
    select: vi.fn(() => updateQuery),
    maybeSingle: vi.fn(async () => ({ data: m.updateMatched ? { id: "store-1" } : null, error: null })),
  };
  m.requireUser.mockResolvedValue({
    user: { id: "user-1" },
    supabase: { from: vi.fn((table: string) => { m.tables.push(table); return call++ === 0 ? adminQuery : updateQuery; }) },
  });
});

describe("DELETE /api/stores/[id]", () => {
  it("clears Chariow credentials but keeps the store row and historical sales intact", async () => {
    const response = await DELETE(new Request("https://vendeo.example/api/stores/store-1", { method: "DELETE" }), { params: Promise.resolve({ id: "store-1" }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(m.updateValues).toMatchObject({
      is_active: false,
      access_token_encrypted: null,
      refresh_token_encrypted: null,
      chariow_api_key_encrypted: null,
      connection_status: "revoked",
    });
    expect(m.tables).toEqual(["stores", "stores"]);
    expect(m.invalidate).toHaveBeenCalledWith("user-1");
  });

  it("does not report success or invalidate caches when no owned row was updated", async () => {
    m.updateMatched = false;

    const response = await DELETE(new Request("https://vendeo.example/api/stores/store-1", { method: "DELETE" }), { params: Promise.resolve({ id: "store-1" }) });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Boutique introuvable ou déjà supprimée." });
    expect(m.invalidate).not.toHaveBeenCalled();
  });
});
