import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ requireUser: vi.fn(), invalidate: vi.fn(), updateValues: null as unknown }));
vi.mock("@/lib/auth", () => ({ requireUser: m.requireUser }));
vi.mock("@/lib/shop/cache", () => ({ invalidateUserStoreList: m.invalidate }));
import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  m.updateValues = null;
  const query: any = {
    update: vi.fn((values: unknown) => { m.updateValues = values; return query; }),
    eq: vi.fn(() => query),
    select: vi.fn(() => query),
    single: vi.fn(async () => ({ data: { id: "store-1", platform: "chariow", connection_status: "revoked" }, error: null })),
  };
  m.requireUser.mockResolvedValue({ user: { id: "user-1" }, supabase: { from: vi.fn(() => query) } });
});

describe("POST /api/integrations/chariow/disconnect", () => {
  it("revokes both OAuth tokens and the encrypted API key without deleting historical sales", async () => {
    const response = await POST(new Request("https://vendeo.example/api/integrations/chariow/disconnect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ store_id: "store-1" }),
    }));

    expect(response.status).toBe(200);
    expect(m.updateValues).toMatchObject({
      access_token_encrypted: null,
      refresh_token_encrypted: null,
      chariow_api_key_encrypted: null,
      connection_status: "revoked",
    });
    expect(m.invalidate).toHaveBeenCalledWith("user-1");
  });
});
