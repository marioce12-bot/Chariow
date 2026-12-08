// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioHomeOnboarding } from "./StudioHomeOnboarding";
import { STUDIO_FORMATS_PAUSED } from "@/lib/studio/availability";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null; container = null;
});

describe("Studio formats temporarily paused", () => {
  it("is switched on", () => { expect(STUDIO_FORMATS_PAUSED).toBe(true); });

  it("greys the three formats, shows the improvement badge and ignores clicks", () => {
    const onSelectMode = vi.fn();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => { root?.render(createElement(StudioHomeOnboarding, { open: true, locale: "fr", onClose: vi.fn(), onSelectMode })); });
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>(".studio-mobile-choice-select"));
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button.disabled).toBe(true);
      expect(button.textContent).toContain("Indisponible pour le moment");
      act(() => button.click());
    }
    expect(onSelectMode).not.toHaveBeenCalled();
    expect(container.querySelectorAll(".studio-mobile-choice.is-unavailable")).toHaveLength(3);
    expect(container.querySelectorAll(".studio-paused-badge")).toHaveLength(3);
    expect(container.textContent).toContain("améliorer cette fonctionnalité");
  });
});
