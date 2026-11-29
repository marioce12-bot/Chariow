import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getMaintenanceNotice: vi.fn() }));
vi.mock("@/lib/maintenance-notice", () => ({ getMaintenanceNotice: mocks.getMaintenanceNotice }));
import { GET } from "./route";

describe("GET /api/maintenance-notice", () => {
  it("exposes only the enabled state and the two public messages", async () => {
    mocks.getMaintenanceNotice.mockResolvedValue({ enabled: true, message_fr: "FR", message_en: "EN", secret: "never returned" });
    const response = await GET();
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toEqual({ enabled: true, message_fr: "FR", message_en: "EN" });
  });
});
