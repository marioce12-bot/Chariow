// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChariowKeyNoticePopup } from "./ChariowKeyNoticePopup";

vi.mock("@/lib/i18n/i18n", () => ({ useI18n: () => ({ locale: "fr", t: (key: string) => key }) }));
const fetchMock = vi.fn();
const onConnect = vi.fn();
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

async function renderPopup(show: boolean) {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ show }) });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(ChariowKeyNoticePopup, { onConnect }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  onConnect.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

describe("ChariowKeyNoticePopup", () => {
  it("claims the notice on the server and opens for an older eligible account", async () => {
    await renderPopup(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith("/api/onboarding/chariow-key-notice", { method: "POST", cache: "no-store" });
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Une petite mise à jour pour connecter ta boutique Chariow");
    expect(document.body.textContent).toContain("Nous sommes désolés pour la gêne. Depuis le 28 novembre, Chariow a changé sa façon d'autoriser les applications : pour connecter ta boutique à Vendeo, tu dois maintenant créer une clé API depuis Chariow et la coller dans Vendeo.");
    expect(document.body.textContent).toContain("Ça prend 1 minute :");
    expect(document.body.textContent).toContain("Clés API");
    expect(document.body.querySelector('a[href="https://wa.me/22991829482"]')).not.toBeNull();
  });

  it("stays absent when the server says the account is newer or the notice was already seen", async () => {
    await renderPopup(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each(["close", "later"] as const)("dismisses when clicking %s", async (action) => {
    await renderPopup(true);
    const button = document.body.querySelector<HTMLButtonElement>(action === "close" ? 'button[aria-label="Fermer"]' : "button:last-of-type");
    expect(button).toBeTruthy();
    await act(async () => { button?.click(); });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(onConnect).not.toHaveBeenCalled();
  });

  it("closes and invokes the connect callback from its CTA", async () => {
    await renderPopup(true);
    const connect = Array.from(document.body.querySelectorAll("button")).find((button) => button.textContent === "Connecter ma boutique");
    await act(async () => { connect?.click(); });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(onConnect).toHaveBeenCalledOnce();
  });
});
