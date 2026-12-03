// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { getTrialNotice } from "@/lib/subscription/trial-notice";
import { TrialEndingPopup } from "@/components/dashboard/TrialEndingPopup";
import { I18nProvider } from "@/lib/i18n/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = new Date("2026-12-03T10:00:00Z");
const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();

describe("getTrialNotice", () => {
  it("returns ending when ≤ 2 days remain", () => {
    expect(getTrialNotice({ status: "trialing", trial_active: true, trial_ends_at: inHours(30) }, now)?.state).toBe("ending");
  });
  it("returns null when the trial is far from the end", () => {
    expect(getTrialNotice({ status: "trialing", trial_active: true, trial_ends_at: inHours(100) }, now)).toBeNull();
  });
  it("returns ended once the trial date has passed", () => {
    expect(getTrialNotice({ status: "past_due", trial_active: false, trial_ends_at: inHours(-5) }, now)?.state).toBe("ended");
  });
  it("returns null for paid subscribers", () => {
    expect(getTrialNotice({ status: "active", trial_active: false, trial_ends_at: inHours(-500) }, now)).toBeNull();
  });
  it("returns null without trial date", () => {
    expect(getTrialNotice({ status: "active", trial_active: false }, now)).toBeNull();
  });
});

describe("TrialEndingPopup", () => {
  const sub = { status: "trialing", trial_active: true, trial_ends_at: new Date(Date.now() + 20 * 3_600_000).toISOString() };
  function mount(subscription: typeof sub | null, onActivate = vi.fn()) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => { root.render(<I18nProvider><TrialEndingPopup subscription={subscription} onActivate={onActivate} /></I18nProvider>); });
    return { host, onActivate, cleanup: () => { act(() => root.unmount()); host.remove(); } };
  }

  it("activates the subscription section from the button and closes", () => {
    const { host, onActivate, cleanup } = mount(sub);
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    act(() => { (host.querySelector(".trial-pop-action") as HTMLButtonElement).click(); });
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    cleanup();
  });

  it("closes with the cross without activating", () => {
    const { host, onActivate, cleanup } = mount(sub);
    act(() => { (host.querySelector(".trial-pop-close") as HTMLButtonElement).click(); });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(onActivate).not.toHaveBeenCalled();
    cleanup();
  });

  it("renders nothing for paid accounts", () => {
    const { host, cleanup } = mount({ status: "active", trial_active: false, trial_ends_at: null } as never);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    cleanup();
  });
});
