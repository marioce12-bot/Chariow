import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: mocks.requireUser }));
import { POST } from "./route";

const USER_ID = "user-older";
function query(result: unknown) {
  const builder: Record<string, any> = {
    select: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(async () => result),
  };
  return builder;
}
function setup({
  createdAt = "2026-11-28T12:00:00.000Z",
  seenAt = null,
  functionalStore = null,
  claimed = { id: USER_ID },
}: {
  createdAt?: string;
  seenAt?: string | null;
  functionalStore?: unknown;
  claimed?: unknown;
} = {}) {
  const profileReads = query({ data: { chariow_api_key_notice_seen_at: seenAt }, error: null });
  const profileClaim = query({ data: claimed, error: null });
  const storeRead = query({ data: functionalStore, error: null });
  const calls: string[] = [];
  const supabase = {
    from: vi.fn((table: string) => {
      calls.push(table);
      if (table === "stores") return storeRead;
      if (table === "profiles") return calls.filter((item) => item === "profiles").length === 1 ? profileReads : profileClaim;
      throw new Error(`Unexpected table ${table}`);
    }),
  };
  mocks.requireUser.mockResolvedValue({ user: { id: USER_ID, created_at: createdAt }, supabase });
  return { supabase, calls, profileClaim, storeRead };
}
async function body(response: Response) { return response.json() as Promise<Record<string, unknown>>; }

beforeEach(() => { vi.resetAllMocks(); setup(); });
afterEach(() => vi.restoreAllMocks());

describe("POST /api/onboarding/chariow-key-notice", () => {
  it("claims and shows once for an older account without a functional API-key connection", async () => {
    const { supabase, profileClaim } = setup();
    const response = await POST();
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({ show: true });
    expect(profileClaim.update).toHaveBeenCalledWith(expect.objectContaining({ chariow_api_key_notice_seen_at: expect.any(String) }));
    expect(profileClaim.is).toHaveBeenCalledWith("chariow_api_key_notice_seen_at", null);
    expect(supabase.from).toHaveBeenCalledTimes(3);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("does not show or query state for a newer account", async () => {
    const { supabase } = setup({ createdAt: "2026-11-29T00:00:00.000Z" });
    const response = await POST();
    expect(await body(response)).toEqual({ show: false });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("does not show or claim for an account with a functional API-key store", async () => {
    const { profileClaim } = setup({ functionalStore: { id: "connected-store" } });
    const response = await POST();
    expect(await body(response)).toEqual({ show: false });
    expect(profileClaim.update).not.toHaveBeenCalled();
  });

  it("does not show or claim again after the server-side dismissal was saved", async () => {
    const { profileClaim } = setup({ seenAt: "2026-11-30T10:00:00.000Z" });
    const response = await POST();
    expect(await body(response)).toEqual({ show: false });
    expect(profileClaim.update).not.toHaveBeenCalled();
  });

  it("does not show when another request already claimed the notice", async () => {
    const { profileClaim } = setup({ claimed: null });
    const response = await POST();
    expect(await body(response)).toEqual({ show: false });
    expect(profileClaim.update).toHaveBeenCalledOnce();
  });
});
