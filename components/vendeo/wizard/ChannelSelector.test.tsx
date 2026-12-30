import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { JSDOM } = require("jsdom");

const { beginConnectRedirect } = vi.hoisted(() => ({ beginConnectRedirect: vi.fn() }));
vi.mock("@/lib/ui/connect-redirect", () => ({ beginConnectRedirect, connectLinkProps: (url: string) => ({ href: url }) }));

import { ChannelSelector } from "./ChannelSelector";

let dom: any;
let container: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  dom = new JSDOM("<!doctype html><div id='root'></div>", { url: "http://localhost" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  container = document.getElementById("root")!;
  root = createRoot(container);
  beginConnectRedirect.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  dom.window.close();
  vi.unstubAllGlobals();
});

async function render(platform: "meta" | "tiktok", fetchImpl: () => Promise<unknown>) {
  vi.stubGlobal("fetch", vi.fn(fetchImpl));
  await act(async () => root.render(createElement(ChannelSelector, { state: { platform } as never, patch: vi.fn(), onReadyChange: vi.fn(), en: false })));
  await act(async () => { await Promise.resolve(); });
}
const ok = (accounts: unknown[]) => () => Promise.resolve({ ok: true, json: () => Promise.resolve({ accounts }) });

describe("ChannelSelector connect popup", () => {
  it("shows the popup when Meta Ads is not connected and its button starts the connection", async () => {
    await render("meta", ok([]));
    expect(container.querySelector('[data-testid="connect-platform-modal"]')).not.toBeNull();
    await act(async () => { (container.querySelector('[data-testid="connect-platform-button"]') as HTMLElement).click(); });
    expect(beginConnectRedirect).toHaveBeenCalledWith("/api/integrations/meta/connect", false);
  });

  it("can be closed with the × button and the inline connect link stays available", async () => {
    await render("meta", ok([]));
    await act(async () => { (container.querySelector('button[aria-label="Fermer"]') as HTMLElement).click(); });
    expect(container.querySelector('[data-testid="connect-platform-modal"]')).toBeNull();
    expect(container.querySelector('a[href="/api/integrations/meta/connect"]')).not.toBeNull();
  });

  it("does not show the popup when an account is connected", async () => {
    await render("meta", ok([{ id: "acc-1" }]));
    expect(container.querySelector('[data-testid="connect-platform-modal"]')).toBeNull();
  });

  it("never picks an ad account for the user: it only reports that the channel is ready", async () => {
    const patch = vi.fn();
    const onReadyChange = vi.fn();
    vi.stubGlobal("fetch", vi.fn(ok([{ id: "acc-1" }])));
    await act(async () => root.render(createElement(ChannelSelector, { state: { platform: "meta" } as never, patch, onReadyChange, en: false })));
    await act(async () => { await Promise.resolve(); });
    expect(patch).not.toHaveBeenCalled();
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
  });

  it("does not show the popup when the check itself fails", async () => {
    await render("meta", () => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }));
    expect(container.querySelector('[data-testid="connect-platform-modal"]')).toBeNull();
  });

  it("only applies to Meta Ads", async () => {
    await render("tiktok", ok([]));
    expect(container.querySelector('[data-testid="connect-platform-modal"]')).toBeNull();
  });
});
