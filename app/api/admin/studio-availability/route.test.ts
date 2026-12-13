import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/admin", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ upsert: mocks.upsert, select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { value: { paused: false } }, error: null }) }) }) }) }) }));

import { GET, PATCH } from "./route";
const patch = (body: unknown) => new Request("http://x/api/admin/studio-availability", { method: "PATCH", body: JSON.stringify(body) });

beforeEach(() => { vi.clearAllMocks(); mocks.upsert.mockResolvedValue({ error: null }); });

describe("admin studio availability", () => {
  it("refuse un non-admin", async () => {
    mocks.requireAdmin.mockResolvedValue({ admin: null, response: new Response(null, { status: 403 }) });
    expect((await GET()).status).toBe(403);
    expect((await PATCH(patch({ paused: false }))).status).toBe(403);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("lit et enregistre le réglage", async () => {
    mocks.requireAdmin.mockResolvedValue({ admin: { id: "a1" }, response: null });
    expect(await (await GET()).json()).toEqual({ paused: false });
    const res = await PATCH(patch({ paused: true }));
    expect(await res.json()).toEqual({ paused: true });
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ key: "studio_availability", value: { paused: true } }), { onConflict: "key" });
  });
  it("rejette une valeur invalide", async () => {
    mocks.requireAdmin.mockResolvedValue({ admin: { id: "a1" }, response: null });
    expect((await PATCH(patch({ paused: "oui" }))).status).toBe(400);
  });
});
