import { describe, expect, it } from "vitest";
import { computeRenewedPeriod } from "@/lib/plans";

const now = new Date("2026-12-30T08:00:00.000Z");

describe("computeRenewedPeriod", () => {
  it("adds 30 days to the end of a running paid subscription and keeps its start", () => {
    const result = computeRenewedPeriod("starter", { status: "active", trial_active: false, current_period_start: "2026-12-10", current_period_end: "2027-01-02" }, now);
    expect(result).toEqual({ start: "2026-12-10", end: "2027-02-01", extended: true });
  });

  it("still stacks when the subscription ends today", () => {
    const result = computeRenewedPeriod("starter", { status: "active", trial_active: false, current_period_start: "2026-11-30", current_period_end: "2026-12-30" }, now);
    expect(result).toMatchObject({ end: "2027-01-29", extended: true });
  });

  it("restarts from today when the subscription has expired", () => {
    const result = computeRenewedPeriod("starter", { status: "past_due", trial_active: false, current_period_start: "2026-11-01", current_period_end: "2026-12-01" }, now);
    expect(result).toEqual({ start: "2026-12-30", end: "2027-01-29", extended: false });
  });

  it("restarts from today when a trial is converted or there is no subscription", () => {
    expect(computeRenewedPeriod("starter", { status: "trialing", trial_active: true, current_period_end: null }, now)).toMatchObject({ start: "2026-12-30", extended: false });
    expect(computeRenewedPeriod("starter", null, now)).toMatchObject({ end: "2027-01-29", extended: false });
  });
});
