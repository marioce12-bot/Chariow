// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MaintenanceNoticeBanner, MAINTENANCE_NOTICE_DISMISSED_KEY } from "@/components/MaintenanceNoticeBanner";
import { MaintenanceNoticeContext } from "@/components/MaintenanceNoticeContext";
import type { MaintenanceNoticeSettings } from "@/lib/maintenance-notice";
import { StoreConnectionGate } from "@/components/dashboard/StoreConnectionGate";
import { StorePlatformDialog } from "@/components/dashboard/StorePlatformDialog";

const localeState = vi.hoisted(() => ({ locale: "fr" }));
vi.mock("@/lib/i18n/i18n", async () => {
  const { translate } = await import("@/lib/i18n/translate");
  return { useI18n: () => ({ locale: localeState.locale, t: (key: string) => translate(localeState.locale as "fr" | "en", key) }) };
});
const activeNotice: MaintenanceNoticeSettings = {
  enabled: true,
  message_fr: "Mise à jour en cours : la connexion des boutiques Chariow est momentanément indisponible. Tes données sont en sécurité et le reste de Vendeo fonctionne normalement. Nous te prévenons dès que c'est rétabli.",
  message_en: "Update in progress: connecting Chariow stores is temporarily unavailable. Your data is safe and the rest of Vendeo works normally. We'll let you know as soon as it's back.",
};
const inactiveNotice = { ...activeNotice, enabled: false };
let container: HTMLDivElement;
let root: Root;

function setup() {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
}
async function render(node: React.ReactNode) {
  await act(async () => root.render(node));
}
function withNotice(notice: MaintenanceNoticeSettings, node: React.ReactNode) {
  return <MaintenanceNoticeContext.Provider value={notice}>{node}</MaintenanceNoticeContext.Provider>;
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  localeState.locale = "fr";
});
beforeEach(() => setup());

describe("bandeau de maintenance Chariow", () => {
  it("is visible with the exact French copy when active", async () => {
    await render(withNotice(activeNotice, <MaintenanceNoticeBanner />));
    expect(container.textContent).toContain(activeNotice.message_fr);
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });

  it("is absent when the database setting is inactive", async () => {
    await render(withNotice(inactiveNotice, <MaintenanceNoticeBanner />));
    expect(container.querySelector(".maintenance-notice-banner")).toBeNull();
  });

  it("dismisses for the browser session and stores the dismissal in sessionStorage", async () => {
    await render(withNotice(activeNotice, <MaintenanceNoticeBanner />));
    const close = container.querySelector<HTMLButtonElement>('button[aria-label="Fermer le bandeau d\'information"]')!;
    await act(async () => close.click());
    expect(container.querySelector(".maintenance-notice-banner")).toBeNull();
    expect(sessionStorage.getItem(MAINTENANCE_NOTICE_DISMISSED_KEY)).toBe("1");
  });

  it("uses the English message when the selected locale is English", async () => {
    localeState.locale = "en";
    await render(withNotice(activeNotice, <MaintenanceNoticeBanner />));
    expect(container.textContent).toContain(activeNotice.message_en);
  });

  it("replaces the onboarding Chariow action with a disabled notice and keeps Retour available", async () => {
    await render(withNotice(activeNotice, <StoreConnectionGate stores={[]} failed onSignOut={() => {}} />));
    const chooseStore = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("J’ai déjà une boutique"))!;
    await act(async () => chooseStore.click());
    const chariow = container.querySelector<HTMLButtonElement>('[aria-label="Chariow"]')!;
    expect(chariow.disabled).toBe(true);
    expect(chariow.textContent).toContain(activeNotice.message_fr);
    expect(container.textContent).not.toContain("La connexion n’a pas abouti");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.includes("Retour"))).toBe(true);
  });

  it("disables the Chariow platform choice in the store dialog during maintenance", async () => {
    const onChoose = vi.fn();
    await render(withNotice(activeNotice, <StorePlatformDialog full={false} busy={false} error="" showShopifyForm={false} onChoose={onChoose} onBack={() => {}} onClose={() => {}}>{null}</StorePlatformDialog>));
    const chariow = container.querySelector<HTMLButtonElement>('[aria-label="Chariow"]')!;
    expect(chariow.disabled).toBe(true);
    expect(chariow.textContent).toContain(activeNotice.message_fr);
    expect(container.querySelector<HTMLButtonElement>('[aria-label="Shopify"]')?.disabled).toBe(true);
    expect(onChoose).not.toHaveBeenCalled();
  });
});
