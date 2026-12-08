import { afterEach, describe, expect, it, vi } from "vitest";
import { activateMetaCampaign, pauseMetaCampaign } from "@/lib/meta/campaigns";

afterEach(() => vi.unstubAllGlobals());

function stubSlowGraph() {
  const started: string[] = [];
  const release: Array<() => void> = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { body?: URLSearchParams }) => {
    started.push(`${url} ${init?.body?.get("status") ?? ""}`);
    return new Promise((resolve) => release.push(() => resolve({ ok: true, status: 200, json: async () => ({ success: true }) })));
  }));
  return { started, release };
}

const input = { campaignId: "c1", adSetId: "s1", adId: "a1", accessToken: "token" };

describe("Meta pause / activate send the three status changes together", () => {
  it.each([["PAUSED", pauseMetaCampaign], ["ACTIVE", activateMetaCampaign]] as const)("%s: campaign, ad set and ad requests start before any answer comes back", async (status, run) => {
    const { started, release } = stubSlowGraph();
    const done = run(input);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toHaveLength(3);
    expect(started.every((entry) => entry.endsWith(status))).toBe(true);
    release.forEach((fn) => fn());
    await expect(done).resolves.toBeUndefined();
  });

  it("rejects when one of the three updates is refused", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { message: "refused" } }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ success: true }) }));
    await expect(pauseMetaCampaign(input)).rejects.toThrow();
  });
});
