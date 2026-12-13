import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ result: { data: null as unknown, error: null as unknown } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => mocks.result }) }) }) }) }));

import { isStudioPaused, resetStudioPausedCache, studioPausedResponse } from "./availability-server";

beforeEach(() => { resetStudioPausedCache(); mocks.result = { data: null, error: null }; });

describe("isStudioPaused", () => {
  it("suit le réglage admin", async () => {
    mocks.result = { data: { value: { paused: false } }, error: null };
    expect(await isStudioPaused()).toBe(false);
    expect(await studioPausedResponse()).toBeNull();
  });
  it("reste fermé sans réglage ou en cas d'erreur, avec un 503", async () => {
    expect(await isStudioPaused()).toBe(true);
    resetStudioPausedCache();
    mocks.result = { data: null, error: { code: "x" } };
    const res = await studioPausedResponse();
    expect(res?.status).toBe(503);
    expect((await res!.json()).code).toBe("studio_paused");
  });
});
