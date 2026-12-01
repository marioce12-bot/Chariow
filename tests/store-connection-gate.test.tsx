import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { StoreData } from "@/components/dashboard/shared";
const language = vi.hoisted(() => ({ locale: "fr" }));
vi.mock("@/lib/i18n/i18n", () => ({ useI18n: () => ({ locale: language.locale, t: (key: string) => key }) }));
import { StoreConnectionGate, hasConnectedChariowStore, shouldShowStoreConnectionGate } from "@/components/dashboard/StoreConnectionGate";
const { JSDOM } = require("jsdom");
const store = (status: string, platform = "chariow", hasApiKey = false): StoreData => ({ id: "shop/1", platform, store_name: "Test", is_active: true, mcp_url: null, connection_status: status, has_api_key: hasApiKey });
let root: ReturnType<typeof createRoot> | undefined;
let dom: any;
function setup() {
  dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://vendeo-studio.site/dashboard" });
  vi.stubGlobal("window", dom.window); vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.getElementById("root")!);
}
async function render(stores: StoreData[] = [], failed = false, onSignOut = vi.fn(), onConnectStart?: () => void | Promise<void>) {
  await act(async () => root!.render(<StoreConnectionGate stores={stores} failed={failed} onSignOut={onSignOut} onConnectStart={onConnectStart} />));
  return onSignOut;
}
async function click(text: string) {
  const button = [...document.querySelectorAll("button")].find(item => item.textContent?.includes(text));
  if (!button) throw new Error(`Missing button: ${text}`);
  await act(async () => { button.click(); await Promise.resolve(); });
  return button;
}
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; dom?.window.close(); vi.unstubAllGlobals(); language.locale = "fr"; });

describe("store connection gate", () => {
  it("only unlocks after a Chariow store connected with an API key", () => {
    expect(hasConnectedChariowStore([])).toBe(false);
    for (const status of ["pending", "failed", "expired", "revoked", "disconnected"]) expect(hasConnectedChariowStore([store(status, "chariow", true)])).toBe(false);
    expect(hasConnectedChariowStore([store("connected", "chariow")])).toBe(false);
    expect(hasConnectedChariowStore([store("connected", "selar", true)])).toBe(false);
    expect(hasConnectedChariowStore([store("failed"), store("connected", "chariow", true)])).toBe(true);
  });
  it("does not mistake offline or failed store loading for a missing connection", () => {
    expect(shouldShowStoreConnectionGate({ stores: [], loading: false, loadFailed: true, offline: false, subscriptionExpired: false })).toBe(false);
    expect(shouldShowStoreConnectionGate({ stores: [], loading: false, loadFailed: false, offline: true, subscriptionExpired: false })).toBe(false);
    expect(shouldShowStoreConnectionGate({ stores: [], loading: false, loadFailed: false, offline: false, subscriptionExpired: false })).toBe(true);
  });
  it("offers the existing-store route and a dedicated guided path for users without a store", async () => {
    setup(); await render();
    const initial = document.querySelector('[role="dialog"]')!.textContent!;
    expect(initial).toContain("As-tu déjà une boutique Chariow ?");
    expect(initial).toContain("J’ai déjà une boutique");
    expect(initial).toContain("Je n’ai pas encore de boutique");
    await click("Je n’ai pas encore de boutique");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Tu viens peut-être de découvrir une belle opportunité");
    await click("Continuer");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Crée ton compte Chariow");
    expect(document.querySelector('a[href="https://chariow.com"]')?.getAttribute("target")).toBe("_blank");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("J’ai déjà créé ma boutique");
  });
  it("renders the no-store onboarding route in English", async () => {
    language.locale = "en"; setup(); await render();
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Do you already have a Chariow store?");
    await click("I don’t have a store yet");
    await click("Continue");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Create or sign in to your Chariow account");
    expect(document.querySelector('a[href="https://chariow.com"]')?.textContent).toContain("Create a Chariow account");
  });
  it("opens the API-key instructions instead of the retired OAuth flow", async () => {
    setup(); const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
    const assign = vi.fn(); vi.stubGlobal("location", { assign });
    await render(); await click("J’ai déjà une boutique");
    expect(document.querySelector("h2")?.textContent).toBe("Connecte ta boutique Chariow");
    expect(document.querySelector('a[href="https://app.chariow.com"]')?.getAttribute("rel")).toBe("noopener noreferrer");
    await click("J’ai déjà ma clé");
    expect(document.querySelector('input[type="password"]')).not.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    const source = readFileSync("components/dashboard/StoreConnectionGate.tsx", "utf8");
    expect(source).not.toContain("/api/integrations/chariow/connect");
  });
  it("awaits onboarding callback before showing the API-key flow", async () => {
    setup(); const order: string[] = [];
    const callback = vi.fn(async () => { await Promise.resolve(); order.push("callback"); });
    await render([], false, vi.fn(), callback);
    await click("J’ai déjà une boutique");
    expect(callback).toHaveBeenCalledOnce();
    expect(order).toEqual(["callback"]);
    expect(document.querySelector("h2")?.textContent).toBe("Connecte ta boutique Chariow");
  });
  it("keeps failed auth feedback and sign-out available", async () => {
    setup(); const signOut = vi.fn(); await render([], true, signOut);
    await click("J’ai déjà une boutique");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("La connexion précédente n’a pas abouti");
    await click("Se déconnecter"); expect(signOut).toHaveBeenCalledOnce();
  });
  it("keeps dashboard auth gate and real sections intact", () => {
    const source = readFileSync("components/Dashboard.tsx", "utf8");
    expect(source).not.toContain("<StoreOnboarding"); expect(source).toContain("inert={needsStoreConnection");
    expect(source).toContain("needsStoreConnection && <StoreConnectionGate");
    expect(source).toContain('if (s === "connected") {\n      setActive(DEFAULT_DASHBOARD_SECTION)');
  });
});
