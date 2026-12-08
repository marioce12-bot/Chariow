import { describe, expect, it } from "vitest";
import { campaignErrorMessage } from "./campaign-errors";
import { translations } from "./translations";
import type { Locale } from "./locales";

function translate(locale: Locale) {
  return (key: string, vars?: Record<string, string | number>) => {
    const value = key.split(".").reduce<unknown>((node, part) => {
      if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
        return (node as Record<string, unknown>)[part];
      }
      return undefined;
    }, translations[locale] as unknown);
    if (typeof value !== "string") return key;
    return Object.entries(vars ?? {}).reduce((text, [name, replacement]) => text.replaceAll(`{${name}}`, String(replacement)), value);
  };
}

describe("campaignErrorMessage", () => {
  it("turns TikTok's payment prompt into clear French and English instructions", () => {
    const raw = "TikTok n’a pas accepté la campagne : Complete payment to continue. Réessaie.";
    const french = campaignErrorMessage(raw, "fr", translate("fr"), "tiktok");
    const english = campaignErrorMessage(raw, "en", translate("en"), "tiktok");

    expect(french).toContain("facturation");
    expect(french).toContain("TikTok Ads Manager");
    expect(english).toContain("billing");
    expect(english).toContain("TikTok Ads Manager");
    expect(french).not.toContain("Complete payment to continue");
    expect(english).not.toContain("Complete payment to continue");
  });

  it("hides the old technical objective_type rejection behind a useful explanation", () => {
    const oldError = "objective_type: one or more value of the params is not acceptable, current is WEBSITE_CONVERSIONS";
    const french = campaignErrorMessage(oldError, "fr", translate("fr"), "tiktok");
    const english = campaignErrorMessage(oldError, "en", translate("en"), "tiktok");

    expect(french).toContain("corrigé");
    expect(english).toContain("corrected");
    expect(french).not.toContain("objective_type");
    expect(french).not.toContain("WEBSITE_CONVERSIONS");
    expect(english).not.toContain("objective_type");
  });

  it("replaces unsupported country codes with localized country names", () => {
    const raw = "Ce compte TikTok ne permet pas de cibler : BJ, NG. Retire ces pays ou sélectionne un autre compte.";
    const french = campaignErrorMessage(raw, "fr", translate("fr"), "tiktok");
    const english = campaignErrorMessage(raw, "en", translate("en"), "tiktok");

    expect(french).toContain("Bénin");
    expect(french).toContain("Nigeria");
    expect(english).toContain("Benin");
    expect(english).toContain("Nigeria");
    expect(english).not.toContain("BJ");
  });

  it("keeps an unrecognized Meta diagnostic visible for support", () => {
    const raw = "Invalid parameter — Impossible de publier cet ensemble de publicités — (subcode 3858196) — [fbtrace_id: AurHtdQx_p_ZT0TEq1DJT64]";
    const message = campaignErrorMessage(raw, "en", translate("en"), "meta");
    expect(message).toContain("3858196");
    expect(message).toContain("AurHtdQx_p_ZT0TEq1DJT64");
  });
});

import { MIN_AGE_ERROR_FR, MIN_AGE_ERROR_EN } from "@/lib/ad-campaigns/age";
import { campaignErrorMessage as campaignErrorMessageAge } from "./campaign-errors";

describe("âge minimum de la cible", () => {
  const t = ((key: string) => key) as Parameters<typeof campaignErrorMessageAge>[2];
  it("affiche un message clair au lieu d'une erreur générique", () => {
    expect(campaignErrorMessageAge(MIN_AGE_ERROR_FR, "fr", t, "meta")).toBe(MIN_AGE_ERROR_FR);
    expect(campaignErrorMessageAge(MIN_AGE_ERROR_FR, "en", t, "meta")).toBe(MIN_AGE_ERROR_EN);
  });
});
