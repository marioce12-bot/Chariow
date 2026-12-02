// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Step4Budget } from "./Step4Budget";
import { DEFAULT_WIZARD_STATE, type WizardState } from "./types";

vi.mock("@/lib/i18n/i18n", () => ({ useI18n: () => ({ locale: "fr", t: (key: string) => key }) }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

async function renderStep(state: Partial<WizardState> = {}, launchesDirectly = true) {
  const patch = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Step4Budget, { state: { ...DEFAULT_WIZARD_STATE, ...state }, patch, onNext: vi.fn(), onBack: vi.fn(), launchesDirectly }));
  });
  return patch;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

describe("Step4Budget scheduling", () => {
  it("offers launch now / schedule and continuous delivery on Meta", async () => {
    await renderStep();
    expect(container.textContent).toContain("Lancer maintenant");
    expect(container.textContent).toContain("Programmer");
    expect(container.textContent).toContain("Diffusion continue (sans date de fin)");
    expect(container.querySelector("#campaign-start-at")).toBeNull();
    expect(container.textContent).toContain("Lancer la campagne");
  });

  it("says the campaign is sent to the platform, not saved as a draft, when the next step launches it", async () => {
    await renderStep();
    expect(container.textContent).toContain("Quand tu appuies sur Lancer");
    expect(container.textContent).not.toContain("enregistrée comme brouillon");
  });

  it("keeps the draft wording when the flow does not launch directly", async () => {
    await renderStep({}, false);
    expect(container.textContent).toContain("enregistrée comme brouillon");
    expect(container.textContent).toContain("Continuer");
  });

  it("shows the date field when scheduled and blocks launch until a valid future date is set", async () => {
    await renderStep({ startMode: "scheduled", startAt: "" });
    expect(container.querySelector("#campaign-start-at")).not.toBeNull();
    expect(container.textContent).toContain("Choisis une date et une heure de lancement.");
    const launch = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Programmer la campagne");
    expect(launch?.disabled).toBe(true);
  });

  it("accepts a start far enough in the future", async () => {
    const local = new Date(Date.now() + 3 * 3_600_000);
    const value = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}T${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}`;
    await renderStep({ startMode: "scheduled", startAt: value });
    const launch = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Programmer la campagne");
    expect(launch?.disabled).toBe(false);
  });

  it("disables the duration field in continuous mode", async () => {
    await renderStep({ continuous: true });
    const duration = container.querySelector<HTMLInputElement>('input[type="number"][max="90"]');
    expect(duration?.disabled).toBe(true);
  });

  it("sends a reference duration (never 0) when continuous and the duration field was emptied", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ campaign: { id: "c1" } }) });
    vi.stubGlobal("fetch", fetchMock);
    await renderStep({ continuous: true, durationDays: 0, product: { id: "p1", name: "Produit", description: null, price: null, currency: null, image: null } });
    const launch = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Lancer la campagne");
    await act(async () => { launch?.click(); await Promise.resolve(); });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.duration_days).toBe(30);
    expect(body.is_continuous).toBe(true);
    expect(body.start_at).toBeNull();
  });

  it("keeps the fixed duration and immediate launch on other networks", async () => {
    await renderStep({ platform: "tiktok", continuous: true, startMode: "scheduled" });
    expect(container.textContent).not.toContain("Diffusion continue");
    expect(container.textContent).not.toContain("Lancer maintenant");
    const duration = container.querySelector<HTMLInputElement>('input[type="number"][max="90"]');
    expect(duration?.disabled).toBe(false);
  });
});
