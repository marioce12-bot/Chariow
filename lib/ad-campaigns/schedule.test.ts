import { describe, expect, it } from "vitest";
import { CONTINUOUS_REFERENCE_DAYS, isoToLocalInput, localInputToIso, metaEndTime, resolveDurationDays, resolveSchedule, scheduledStartForMeta } from "./schedule";

const now = new Date("2026-12-02T08:00:00.000Z");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

describe("resolveSchedule", () => {
  it("treats an absent start as an immediate launch and keeps the continuous flag", () => {
    expect(resolveSchedule({}, now)).toEqual({ ok: true, startAt: null, continuous: false });
    expect(resolveSchedule({ start_at: null, is_continuous: true }, now)).toEqual({ ok: true, startAt: null, continuous: true });
    expect(resolveSchedule({ start_at: "", is_continuous: "true" }, now)).toEqual({ ok: true, startAt: null, continuous: false });
  });

  it("accepts a start between 10 minutes and 90 days from now", () => {
    expect(resolveSchedule({ start_at: at(60) }, now)).toEqual({ ok: true, startAt: at(60), continuous: false });
    expect(resolveSchedule({ start_at: at(10) }, now).ok).toBe(true);
    expect(resolveSchedule({ start_at: at(90 * 24 * 60) }, now).ok).toBe(true);
  });

  it("rejects past, too-soon, too-far and invalid dates", () => {
    expect(resolveSchedule({ start_at: at(-5) }, now).ok).toBe(false);
    expect(resolveSchedule({ start_at: at(9) }, now).ok).toBe(false);
    expect(resolveSchedule({ start_at: at(90 * 24 * 60 + 1) }, now).ok).toBe(false);
    expect(resolveSchedule({ start_at: "pas une date" }, now).ok).toBe(false);
    expect(resolveSchedule({ start_at: 12345 }, now).ok).toBe(false);
  });
});

describe("scheduledStartForMeta and metaEndTime", () => {
  it("sends a start to Meta only while it is still in the future", () => {
    expect(scheduledStartForMeta(at(60), now)).toBe(at(60));
    expect(scheduledStartForMeta(at(1), now)).toBeNull();
    expect(scheduledStartForMeta(at(-30), now)).toBeNull();
    expect(scheduledStartForMeta(null, now)).toBeNull();
  });

  it("has no end in continuous mode", () => {
    expect(metaEndTime({ startAt: null, durationDays: 5, continuous: true }, now)).toBeNull();
    expect(metaEndTime({ startAt: at(60), durationDays: 5, continuous: true }, now)).toBeNull();
  });

  it("counts the duration from the scheduled start, or from now for an immediate launch", () => {
    const day = 24 * 60;
    expect(metaEndTime({ startAt: null, durationDays: 3 }, now)).toBe(at(3 * day));
    expect(metaEndTime({ startAt: at(2 * day), durationDays: 3 }, now)).toBe(at(5 * day));
    // début programmé déjà passé au moment du lancement : la campagne démarre maintenant
    expect(metaEndTime({ startAt: at(-60), durationDays: 3 }, now)).toBe(at(3 * day));
    expect(metaEndTime({ startAt: null, durationDays: 0 }, now)).toBeNull();
  });
});

describe("datetime-local conversion", () => {
  it("round-trips through the user's local time zone", () => {
    const local = isoToLocalInput("2026-12-02T08:30:00.000Z");
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(localInputToIso(local)).toBe("2026-12-02T08:30:00.000Z");
    expect(isoToLocalInput(null)).toBe("");
    expect(localInputToIso("")).toBeNull();
    expect(localInputToIso("nope")).toBeNull();
  });
});

describe("resolveDurationDays", () => {
  it("keeps a valid duration", () => {
    expect(resolveDurationDays(5, false)).toBe(5);
    expect(resolveDurationDays("90", true)).toBe(90);
  });

  it("rejects an empty, zero or out-of-range duration when the campaign has an end", () => {
    for (const value of [0, "", null, undefined, -1, 91, 2.5, "abc"]) expect(resolveDurationDays(value, false)).toBeNull();
  });

  it("falls back to the reference duration in continuous mode instead of failing", () => {
    for (const value of [0, "", null, undefined, 91]) expect(resolveDurationDays(value, true)).toBe(CONTINUOUS_REFERENCE_DAYS);
  });
});
