import { describe, expect, it } from "vitest";
import { isPlainMetaPause, markMetaPausedReason } from "@/lib/meta/status";

const SUFFIX = "Vérifie le compte, la campagne, l’ensemble de publicités et la facturation dans Meta Ads Manager.";

describe("isPlainMetaPause", () => {
  it.each(["PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "AD_PAUSED"])("hides the message for a plain %s pause", (state) => {
    expect(isPlainMetaPause(markMetaPausedReason(`Meta signale la publicité en pause (état ${state}). ${SUFFIX}`))).toBe(true);
  });
  it("keeps the message when the ad account itself has a problem", () => {
    expect(isPlainMetaPause(markMetaPausedReason(`Meta signale la publicité en pause (état CAMPAIGN_PAUSED) (compte désactivé). ${SUFFIX}`))).toBe(false);
  });
  it("keeps billing and disabled messages", () => {
    expect(isPlainMetaPause(markMetaPausedReason(`Meta demande de vérifier les informations de facturation. ${SUFFIX}`))).toBe(false);
    expect(isPlainMetaPause(markMetaPausedReason(`Meta signale la publicité en pause (état DISABLED). ${SUFFIX}`))).toBe(false);
  });
  it("ignores errors that are not Meta pause reasons", () => {
    expect(isPlainMetaPause("Invalid parameter")).toBe(false);
    expect(isPlainMetaPause(null)).toBe(false);
  });
});
