import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, eq, order } = vi.hoisted(() => ({ requireUser: vi.fn(), eq: vi.fn(), order: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser }));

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
    const response = await GET();
    expect(response.status).toBe(200);
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(eq).toHaveBeenCalledWith("is_active", true);
    expect((await response.json()).accounts).toHaveLength(1);
  });
});
