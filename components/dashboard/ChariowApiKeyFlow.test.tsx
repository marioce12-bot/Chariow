// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHARIOW_API_KEY_STEP_STORAGE_KEY, ChariowApiKeyFlow } from "./ChariowApiKeyFlow";

vi.mock("@/lib/i18n/i18n", () => ({
  useI18n: () => ({ locale: "fr", t: (key: string) => key }),
}));

const fetchMock = vi.fn();
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const connected = vi.fn();
const secret = "sk_test_private_demo_value";

async function renderFlow(props: Partial<React.ComponentProps<typeof ChariowApiKeyFlow>> = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(ChariowApiKeyFlow, { onConnected: connected, ...props }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function moveToPaste() {
  const haveKey = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "J’ai déjà ma clé");
  expect(haveKey).toBeTruthy();
  await act(async () => { haveKey?.click(); });
}

async function fillSecret(input: HTMLInputElement | null) {
  if (!input) throw new Error("API key input not found");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, secret);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  connected.mockReset();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe("ChariowApiKeyFlow", () => {
  it("opens Chariow in a safe new tab and persists only the paste step", async () => {
    await renderFlow({ embedded: true });
    const link = container.querySelector<HTMLAnchorElement>('a[href="https://app.chariow.com"]');
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(container.textContent).toContain("Démonstration vidéo bientôt disponible");

    await moveToPaste();
    expect(window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY)).toBe("paste");
    await fillSecret(container.querySelector<HTMLInputElement>('input[type="password"]'));
    expect(window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY)).toBe("paste");
    expect(window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY)).not.toContain(secret);
    expect(window.localStorage.length).toBe(0);

    const previousContainer = container;
    act(() => root.unmount());
    previousContainer.remove();
    await renderFlow({ embedded: true });
    expect(container.querySelector<HTMLInputElement>('input[type="password"]')).not.toBeNull();
    expect(container.querySelector<HTMLInputElement>('input[type="password"]')?.value).toBe("");
    expect(window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY)).toBe("paste");
  });

  it("pastes clipboard text into memory without persisting the key", async () => {
    const readText = vi.fn().mockResolvedValue(secret);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText } });
    await renderFlow({ embedded: true });
    await moveToPaste();
    const paste = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Coller depuis le presse-papiers");
    await act(async () => { paste?.click(); await Promise.resolve(); });
    expect(readText).toHaveBeenCalledOnce();
    expect(container.querySelector<HTMLInputElement>("input")?.value).toBe(secret);
    expect(window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY)).toBe("paste");
    expect(window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY)).not.toContain(secret);
    expect(window.localStorage.length).toBe(0);
  });

  it("posts the key without rendering a response leak, clears it and calls onConnected", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ store: { name: "Boutique" }, has_api_key: true, apiKey: secret }) });
    await renderFlow({ embedded: true, storeId: "store_ab12" });
    await moveToPaste();
    const input = container.querySelector<HTMLInputElement>("input");
    await fillSecret(input);
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [, request] = fetchMock.mock.calls[0];
    expect(JSON.parse(request.body)).toEqual({ apiKey: secret, storeId: "store_ab12" });
    expect(connected).toHaveBeenCalledOnce();
    expect(input?.value).toBe("");
    expect(container.querySelector<HTMLInputElement>("input")).toBeNull();
    expect(container.textContent).not.toContain(secret);
    expect(window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it("shows the exact missing scopes and a localized rate-limit message", async () => {
    await renderFlow({ embedded: true });
    await moveToPaste();
    const input = container.querySelector<HTMLInputElement>("input");
    const submit = async (response: { ok: boolean; json: () => Promise<unknown> }) => {
      fetchMock.mockResolvedValueOnce(response);
      await fillSecret(input);
      await act(async () => {
        container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };

    await submit({ ok: false, json: async () => ({ code: "MISSING_SCOPES", missing_scopes: ["sales.read", "products.read"] }) });
    expect(container.textContent).toContain("sales.read");
    expect(container.textContent).toContain("products.read");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("La clé doit inclure les autorisations suivantes");

    await submit({ ok: false, json: async () => ({ code: "RATE_LIMITED", retry_after_seconds: 23 }) });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Trop de tentatives");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("23");
  });

  it("shows an unknown response code and WhatsApp support in the generic error", async () => {
    await renderFlow({ embedded: true });
    await moveToPaste();
    const input = container.querySelector<HTMLInputElement>("input");
    await fillSecret(input);
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ code: "FUTURE_ROUTE_ERROR" }) });
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Une erreur est survenue");
    expect(alert?.textContent).toContain("Code : FUTURE_ROUTE_ERROR");
    expect(alert?.querySelector('a[href="https://wa.me/22991829482"]')).not.toBeNull();
  });
});
