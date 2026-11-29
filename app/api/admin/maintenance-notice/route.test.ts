import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), createAdminClient: vi.fn(), from: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/admin", () => ({ requireAdmin: mocks.requireAdmin }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("next/cache", () => ({ unstable_cache: (callback: (...args: any[]) => any) => callback, revalidateTag: mocks.revalidateTag }));
import { GET, PATCH } from "./route";

function makeQuery() {
  const query: any = {};
  query.select = vi.fn(() => query);
  query.eq = vi.fn(() => query);
  query.maybeSingle = vi.fn(async () => ({ data: { value: { enabled: true, message_fr: "FR", message_en: "EN", private: "must not leak" } }, error: null }));
  query.upsert = vi.fn(() => query);
  query.then = (resolve: (value: unknown) => unknown, reject: (cause: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve, reject);
  return query;
}
let query: ReturnType<typeof makeQuery>;
beforeEach(() => {
  vi.clearAllMocks();
  query = makeQuery();
  mocks.requireAdmin.mockResolvedValue({ admin: { id: "admin-id", role: "super_admin" }, response: null });
  mocks.createAdminClient.mockReturnValue({ from: mocks.from });
  mocks.from.mockReturnValue(query);
});

describe("/api/admin/maintenance-notice", () => {
  it("refuses access before reading platform settings when the caller is not a super-admin", async () => {
    const { NextResponse } = await import("next/server");
    mocks.requireAdmin.mockResolvedValue({ admin: null, response: NextResponse.json({ error: "denied" }, { status: 403 }) });
    const response = await GET();
    expect(response.status).toBe(403);
    expect(mocks.requireAdmin).toHaveBeenCalledWith(["super_admin"]);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("returns only the enabled flag and bilingual public copy", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ notice: { enabled: true, message_fr: "FR", message_en: "EN" } });
    expect(mocks.from).toHaveBeenCalledWith("platform_settings");
    expect(query.select).toHaveBeenCalledWith("value");
    expect(query.eq).toHaveBeenCalledWith("key", "maintenance_notice");
  });

  it("validates and upserts only the maintenance setting, then invalidates the 60-second cache", async () => {
    const notice = { enabled: false, message_fr: "Texte FR", message_en: "Text EN" };
    const response = await PATCH(new Request("https://vendeo.example/api/admin/maintenance-notice", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(notice),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ notice });
    expect(query.upsert).toHaveBeenCalledWith({
      key: "maintenance_notice",
      value: notice,
      description: "Bandeau public d’information sur la maintenance Chariow.",
      updated_by: "admin-id",
    }, { onConflict: "key" });
    expect(mocks.revalidateTag).toHaveBeenCalledWith("maintenance-notice");
  });

  it("rejects malformed copy without writing", async () => {
    const response = await PATCH(new Request("https://vendeo.example/api/admin/maintenance-notice", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, message_fr: "", message_en: "EN" }),
    }));
    expect(response.status).toBe(400);
    expect(query.upsert).not.toHaveBeenCalled();
  });
});
