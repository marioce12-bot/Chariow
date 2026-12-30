// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { MissingFieldsHint } from "./MissingFieldsHint";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

async function renderHint(missing: string[], en = false) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => { root.render(createElement(MissingFieldsHint, { missing, en })); });
}

afterEach(() => { act(() => root?.unmount()); container?.remove(); });

describe("MissingFieldsHint", () => {
  it("lists what is missing so the user knows why Next is disabled", async () => {
    await renderHint(["choisir un compte publicitaire", "choisir le pixel de ta boutique"]);
    const text = container.querySelector("[data-testid=missing-fields-hint]")?.textContent ?? "";
    expect(text).toContain("Pour continuer");
    expect(text).toContain("choisir un compte publicitaire · choisir le pixel de ta boutique");
  });

  it("renders nothing when nothing is missing", async () => {
    await renderHint([], true);
    expect(container.firstChild).toBeNull();
  });
});
