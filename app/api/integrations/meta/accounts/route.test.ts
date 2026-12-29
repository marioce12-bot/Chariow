import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, eq, order } = vi.hoisted(() => ({ requireUser: vi.fn(), eq: vi.fn(), order: vi.fn() }));
const { fetchMetaAccounts } = vi.hoisted(() => ({ fetchMetaAccounts: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("@/lib/meta/api", () => ({ fetchMetaAccounts }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: (value: string) => `plain:${value}` }));

import { GET } from "./route";

beforeEach(() => {
  vi.resetAllMocks();
  const query: Record<string, unknown> = {};
  query.select = vi.fn(() => query);
  query.eq = eq.mockImplementation(() => query);
  query.order = order.mockResolvedValue({ data: [{ id: "a1", name: "DIGITAL", last_sync_error: null }], error: null });
  requireUser.mockResolvedValue({ supabase: { from: vi.fn(() => query) }, user: { id: "user-1" }, response: null });
});

describe("GET /api/integrations/meta/accounts", () => {
  it("only lists active accounts so a disconnected account no longer shows as connected", async () => {
    const response = await GET(new Request("https://x.test/api/integrations/meta/accounts"));
    expect(response.status).toBe(200);
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(eq).toHaveBeenCalledWith("is_active", true);
    expect((await response.json()).accounts).toHaveLength(1);
  });

  it("with ?refresh=1 pulls renamed accounts from Meta before listing", async () => {
    fetchMetaAccounts.mockResolvedValue([{ id: "act_123", name: "Nouveau nom", currency: "XOF" }]);
    const updates: Array<Record<string, unknown>> = [];
    const stored = [{ id: "a1", meta_integration_id: "i1", meta_account_id: "123", name: "123", currency: "XOF", access_token_encrypted: "tok", is_active: true }];
    const builder = (table: string) => {
      const q: any = {};
      q.select = vi.fn(() => q);
      q.eq = vi.fn(() => q);
      q.update = vi.fn((patch: Record<string, unknown>) => { updates.push(patch); return q; });
      q.order = vi.fn(() => Promise.resolve({ data: [{ id: "a1", name: updates[0]?.name ?? "123", last_sync_error: null }], error: null }));
      q.then = (resolve: (value: unknown) => void) => resolve({ data: stored, error: null });
      return q;
    };
    requireUser.mockResolvedValue({ supabase: { from: builder }, user: { id: "user-1" }, response: null });
    const response = await GET(new Request("https://x.test/api/integrations/meta/accounts?refresh=1"));
    expect(fetchMetaAccounts).toHaveBeenCalledWith("plain:tok");
    expect(updates).toEqual([{ name: "Nouveau nom" }]);
    expect((await response.json()).accounts[0].name).toBe("Nouveau nom");
  });

  it("adds an ad account created at Meta after the connection, but not a disconnected one", async () => {
    fetchMetaAccounts.mockResolvedValue([
      { id: "act_123", name: "Ancien", currency: "XOF" },
      { id: "act_999", name: "Nouveau compte", currency: "USD" },
      { id: "act_555", name: "Déconnecté", currency: "XOF" },
    ]);
    const upserts: Array<Record<string, unknown>> = [];
    const stored = [
      { id: "a1", meta_integration_id: "i1", meta_account_id: "123", name: "Ancien", currency: "XOF", access_token_encrypted: "tok", token_expires_at: null, is_active: true },
      { id: "a2", meta_integration_id: "i1", meta_account_id: "555", name: "Déconnecté", currency: "XOF", access_token_encrypted: "tok", token_expires_at: null, is_active: false },
    ];
    const builder = () => {
      const q: any = {};
      q.select = vi.fn(() => q);
      q.eq = vi.fn(() => q);
      q.update = vi.fn(() => q);
      q.upsert = vi.fn((row: Record<string, unknown>) => { upserts.push(row); return Promise.resolve({ error: null }); });
      q.order = vi.fn(() => Promise.resolve({ data: [], error: null }));
      q.then = (resolve: (value: unknown) => void) => resolve({ data: stored, error: null });
      return q;
    };
    requireUser.mockResolvedValue({ supabase: { from: builder }, user: { id: "user-1" }, response: null });
    await GET(new Request("https://x.test/api/integrations/meta/accounts?refresh=1"));
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({ meta_account_id: "999", name: "Nouveau compte", currency: "USD", meta_integration_id: "i1", is_active: true });
  });

  it("does not call Meta without the refresh flag", async () => {
    await GET(new Request("https://x.test/api/integrations/meta/accounts"));
    expect(fetchMetaAccounts).not.toHaveBeenCalled();
  });
});
