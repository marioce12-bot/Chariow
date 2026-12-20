import { act, createElement } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { JSDOM } = require("jsdom") as { JSDOM: new (html: string, options: { url: string }) => any };

let dom: any; let root: Root; let container: HTMLElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "http://localhost" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage });
  container = dom.window.document.getElementById("root")!; root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); dom.window.close(); });

async function mount(enabled: boolean) {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ enabled }) })));
  const { HolidayTheme } = await import("./HolidayTheme");
  await act(async () => { root.render(createElement(HolidayTheme)); await new Promise((r) => setTimeout(r, 0)); });
}

describe("HolidayTheme", () => {
  it("applique le thème quand l'admin l'active et mémorise le choix", async () => {
    await mount(true);
    expect(document.documentElement.getAttribute("data-holiday")).toBe("christmas");
    expect(localStorage.getItem("vendeo-holiday")).toBe("1");
    expect(container.querySelector("canvas.holiday-snow")?.getAttribute("aria-hidden")).toBe("true");
  });
  it("retire le thème quand l'admin le désactive", async () => {
    document.documentElement.setAttribute("data-holiday", "christmas");
    localStorage.setItem("vendeo-holiday", "1");
    await mount(false);
    expect(document.documentElement.hasAttribute("data-holiday")).toBe(false);
    expect(localStorage.getItem("vendeo-holiday")).toBe("0");
  });
});
