import { describe, expect, it } from "vitest";
import { buildGeoTargeting, deriveCountries, locationsFromCampaign, wizardStateForProductSelection, DEFAULT_WIZARD_STATE, type ChariowProductLite, type EditableCampaign, type GeoLocation } from "./types";

const africa: GeoLocation = { key: "africa", name: "Afrique", type: "country_group", countryCodes: [] };
const europe: GeoLocation = { key: "europe", name: "Europe", type: "country_group", countryCodes: [] };

describe("Meta geographic country groups", () => {
  it("keeps Africa and Europe as official group keys separate from country codes", () => {
    expect(deriveCountries([africa, europe])).toEqual([]);
    expect(buildGeoTargeting([africa, europe])).toEqual({
      countries: [],
      country_groups: ["africa", "europe"],
      regions: [],
      cities: [],
    });
  });

  it("restores both supported groups when a saved campaign is edited", () => {
    const campaign = {
      id: "campaign-1",
      product_id: null,
      platform: "meta",
      countries: [],
      geo_targeting: { countries: [], country_groups: ["africa", "europe"] },
      daily_budget: 5,
      duration_days: 5,
    } satisfies EditableCampaign;

    expect(locationsFromCampaign(campaign)).toEqual([
      { key: "africa", name: "Afrique", type: "country_group" },
      { key: "europe", name: "Europe", type: "country_group" },
    ]);
  });
});

describe("wizardStateForProductSelection", () => {
  const oldProduct: ChariowProductLite = {
    id: "prd_old",
    name: "Ancien produit",
    description: null,
    price: null,
    currency: null,
    image: null,
    url: "https://shop.example/old-product",
  };

  it("pre-fills the selected product page URL", () => {
    const next = wizardStateForProductSelection(
      { ...DEFAULT_WIZARD_STATE, product: oldProduct },
      { ...oldProduct, id: "prd_new", name: "Nouveau produit", url: "https://shop.example/prd_new" },
    );

    expect(next.destinationUrl).toBe("https://shop.example/prd_new");
  });

  it("turns a store-home fallback into the public product page using the product ID", () => {
    const next = wizardStateForProductSelection(
      { ...DEFAULT_WIZARD_STATE, product: oldProduct },
      { ...oldProduct, id: "prd_new", name: "Nouveau produit", url: "https://shop.example", urlIsFallback: true },
    );

    expect(next.destinationUrl).toBe("https://shop.example/prd_new");
  });
});

describe("wizardStateForProductSelection — changement de produit", () => {
  const prod = (id: string, name: string) => ({ id, name, description: null, price: 1, currency: "XOF", image: null, url: `https://x.test/${id}` });
  const base = { ...DEFAULT_WIZARD_STATE, product: prod("a", "A"), adSetName: "Ensemble A", adName: "Pub A", mediaUrl: "https://img/a.png", carouselUrls: ["https://img/a2.png"], carouselSaved: true, adText: "Texte A", title: "Titre A", destinationUrl: "https://x.test/a", dailyBudget: 12, minAge: 22, maxAge: 40, callToAction: "SHOP_NOW" as const };

  it("pré-remplit le visuel avec la couverture HTTPS du nouveau produit", () => {
    const next = wizardStateForProductSelection(base, { ...prod("b", "B"), image: "https://cdn.test/b-cover.jpg" });
    expect(next.mediaUrl).toBe("https://cdn.test/b-cover.jpg");
    expect(next.carouselUrls).toEqual([]);
  });

  it("ignore une couverture non HTTPS", () => {
    expect(wizardStateForProductSelection(base, { ...prod("b", "B"), image: "http://cdn.test/b.jpg" }).mediaUrl).toBe("");
  });

  it("garde le visuel choisi quand on re-sélectionne le même produit", () => {
    const next = wizardStateForProductSelection({ ...base, mediaUrl: "" }, { ...prod("a", "A"), image: "https://cdn.test/a.jpg" });
    expect(next.mediaUrl).toBe("");
  });

  it("vide le contenu du produit précédent mais garde les réglages", () => {
    const next = wizardStateForProductSelection(base, prod("b", "B"));
    expect(next).toMatchObject({ adSetName: "", adName: "", mediaUrl: "", carouselUrls: [], carouselSaved: false, adText: "", title: "" });
    expect(next.destinationUrl).toContain("/b");
    expect(next).toMatchObject({ dailyBudget: 12, minAge: 22, maxAge: 40, callToAction: "SHOP_NOW" });
  });
  it("ne touche à rien si le produit est le même", () => {
    const next = wizardStateForProductSelection(base, prod("a", "A"));
    expect(next).toMatchObject({ adText: "Texte A", title: "Titre A", mediaUrl: "https://img/a.png", destinationUrl: "https://x.test/a" });
  });
});
