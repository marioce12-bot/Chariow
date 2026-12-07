// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { connectLinkProps, connectRedirectLabel, platformNameFromConnectUrl, showConnectRedirect } from "@/lib/ui/connect-redirect";

afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers(); });

describe("connect redirect", () => {
  it("labels the wait in French and English", () => {
    expect(connectRedirectLabel("Meta Ads", false)).toBe("Ouverture de Meta Ads…");
    expect(connectRedirectLabel("Meta Ads", true)).toBe("Opening Meta Ads…");
  });
  it("names the network from the connect URL", () => {
    expect(platformNameFromConnectUrl("/api/integrations/meta/connect")).toBe("Meta Ads");
    expect(platformNameFromConnectUrl("/api/integrations/tiktok/connect")).toBe("TikTok Ads");
    expect(platformNameFromConnectUrl("/api/integrations/pinterest/connect")).toBe("Pinterest Ads");
  });
  it("shows a single spinner overlay with the text", () => {
    showConnectRedirect("Ouverture de Meta Ads…");
    showConnectRedirect("Ouverture de Meta Ads…");
    const overlays = document.querySelectorAll("#vendeo-connect-redirect");
    expect(overlays).toHaveLength(1);
    expect(overlays[0].textContent).toBe("Ouverture de Meta Ads…");
    expect(overlays[0].querySelector(".vendeo-connect-spinner")).not.toBeNull();
  });
  it("lets modified clicks (new tab) pass through without the overlay", () => {
    const props = connectLinkProps("/api/integrations/meta/connect", false);
    const preventDefault = vi.fn();
    props.onClick({ preventDefault, ctrlKey: true, button: 0 });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(document.getElementById("vendeo-connect-redirect")).toBeNull();
  });
  it("shows the overlay and cancels the default navigation on a normal click", () => {
    const props = connectLinkProps("/api/integrations/meta/connect", false);
    const preventDefault = vi.fn();
    props.onClick({ preventDefault, button: 0 });
    expect(preventDefault).toHaveBeenCalled();
    expect(document.getElementById("vendeo-connect-redirect")?.textContent).toBe("Ouverture de Meta Ads…");
  });
});
