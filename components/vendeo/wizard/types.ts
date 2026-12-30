// components/vendeo/wizard/types.ts

import { WORLD_COUNTRIES } from "@/lib/geo/countries";
import { DEFAULT_META_CTA, LEGACY_META_CTA, normalizeMetaCta, type MetaCtaType } from "@/lib/meta/cta";
import { stripVendeoCampaignTracking } from "@/lib/meta/tracking";
import type { MetaGenderTarget, MetaInterestTarget, MetaLocaleTarget } from "@/lib/ad-campaigns/meta-targeting";
import { isMetaCountryGroup, metaCountryGroupLabel } from "@/lib/ad-campaigns/geo";
import { isoToLocalInput } from "@/lib/ad-campaigns/schedule";

export type Platform = "meta" | "tiktok" | "pinterest";
export type Objective = "sales" | "traffic" | "engagement" | "leads";
// Le wizard ne choisit pas les placements : Meta optimise automatiquement la diffusion.
export type Placement = "auto";

export interface ChariowProductLite {
  id: string;
  name: string;
  description: string | null;
  price: number | string | null;
  currency: string | null;
  image: string | null;
  url?: string | null;
  urlIsFallback?: boolean;
}

// Un lieu ciblé par le widget de recherche d'audience (étape 3). "key" est
// soit un code pays ISO 3166-1 alpha-2, une clé de région/ville Meta, soit le
// code d'un groupe géographique Meta (ex. "africa").
export type GeoLocation =
  | { key: string; name: string; type: "country" | "region" | "city"; countryCode: string }
  | { key: string; name: string; type: "country_group"; countryCodes?: string[] };

export interface WizardState {
  // Étape 1
  storeId: string | null;
  product: ChariowProductLite | null;

  // Étape 2 — Ensemble de publicités
  platform: Platform;
  objective: Objective; // toujours "sales" : pas de sélecteur, pas d'écran "Campagne" (nom/budget) — voir Step2NetworkCreative
  adSetName: string;
  placement: Placement;
  // Comptes déjà connectés (à fournir par le parent, cf. INTEGRATION_WIZARD.md)
  metaAdAccountId?: string;
  tiktokAdAccountId?: string;
  pinterestAdAccountId?: string;

  // Étape 2 — Publicité
  adName: string;
  mediaUrl: string;
  // Carrousel (Meta) : images supplémentaires après l'image principale (mediaUrl). Vide = image unique.
  carouselUrls: string[];
  // La campagne enregistrée avait déjà un carrousel : sert à envoyer la liste vide si l'utilisateur le retire.
  carouselSaved: boolean;
  adText: string;
  title: string;
  destinationUrl: string;
  // Bouton d'appel à l'action (Meta uniquement) — éditeur "Configuration de la publicité".
  callToAction: MetaCtaType;
  // Advantage+ (Meta uniquement) : créative = améliorations automatiques du visuel/texte (étape 2) ;
  // audience = Meta peut élargir l'audience au-delà du ciblage choisi (étape 3).
  advantageCreative: boolean;
  advantageAudience: boolean;
  // "Identité" de la publicité (page Meta / identité TikTok)
  metaPageId?: string;
  // Pixel Meta choisi au lancement (obligatoire seulement si le compte pub en a plusieurs).
  metaPixelId?: string;
  tiktokIdentityId?: string;
  tiktokIdentityType?: string;

  // Étape 3 — Audience : "locations" porte le détail (pays/région/ville) choisi
  // via le widget de recherche ; "countries" reste la liste dérivée des seuls
  // codes pays (unique/dédupliquée), conservée pour compatibilité avec la
  // colonne `countries text[]` existante et avec TikTok, qui ne cible que par pays.
  locations: GeoLocation[];
  countries: string[];
  minAge: number;
  maxAge: number;
  /** Filtres Meta facultatifs; null/[] signifie une audience sans filtre supplémentaire. */
  metaGender: MetaGenderTarget | null;
  metaInterests: MetaInterestTarget[];
  /** Langues d’interface ciblées (Meta). Vide = toutes les langues. */
  metaLocales: MetaLocaleTarget[];

  // Étape 4
  dailyBudget: number; // budget net qui alimente réellement la campagne (en $, converti au taux Meta/TikTok du compte)
  durationDays: number;
  /** Lancement : "now" = dès le clic sur Lancer ; "scheduled" = à la date `startAt` (Meta uniquement). */
  startMode: "now" | "scheduled";
  /** Début programmé au format du champ datetime-local (fuseau de l'utilisateur). Vide = lancement immédiat. */
  startAt: string;
  /** Diffusion continue (Meta) : pas de date de fin. `durationDays` n'est alors qu'une référence pour l'estimation du budget. */
  continuous: boolean;

  // Rempli après création du brouillon (étape 4 → étape 5)
  campaignId: string | null;

  // Mode « modification » : id de la campagne existante que le wizard met à
  // jour (PATCH) au lieu d'en créer une nouvelle (POST).
  editingCampaignId?: string | null;
}

/** Campagne existante telle que renvoyée par GET /api/ad-campaigns. */
export interface EditableCampaign {
  id: string;
  product_id: string | null;
  product_name?: string | null;
  platform: Platform;
  objective?: string | null;
  ad_set_name?: string | null;
  ad_name?: string | null;
  title?: string | null;
  ad_text?: string | null;
  media_url?: string | null;
  carousel_urls?: string[] | null;
  destination_url?: string | null;
  call_to_action?: string | null;
  advantage_creative?: boolean | null;
  advantage_audience?: boolean | null;
  meta_targeting?: { gender?: MetaGenderTarget | null; interests?: MetaInterestTarget[]; locales?: MetaLocaleTarget[] } | null;
  countries?: string[] | null;
  geo_targeting?: { countries?: string[]; country_groups?: string[]; regions?: { key: string; name: string }[]; cities?: { key: string; name: string }[] } | null;
  min_age?: number | null;
  max_age?: number | null;
  daily_budget: number | string;
  duration_days: number;
  start_at?: string | null;
  is_continuous?: boolean | null;
  meta_ad_account_id?: string | null;
  meta_page_id?: string | null;
  tiktok_ad_account_id?: string | null;
  pinterest_ad_account_id?: string | null;
  /** Marqueur d’interface : les lieux copiés d’une source historique ne sont pas des pays/audiences gagnants vérifiés. */
  geographyRecommendationUnavailable?: boolean;
}

export const DEFAULT_WIZARD_STATE: WizardState = {
  storeId: null,
  product: null,
  platform: "meta",
  objective: "sales",
  adSetName: "",
  placement: "auto",
  adName: "",
  mediaUrl: "",
  carouselUrls: [],
  carouselSaved: false,
  adText: "",
  title: "",
  destinationUrl: "",
  callToAction: DEFAULT_META_CTA,
  advantageCreative: true,
  advantageAudience: false, // désactivé : on garde exactement l'âge et les lieux choisis
  locations: [], // aucun pays prérempli : l’utilisateur choisit lui-même
  countries: [],
  minAge: 18,
  maxAge: 45,
  metaGender: null,
  metaInterests: [],
  metaLocales: [],
  dailyBudget: 5, // en $ (minimum 1) : l'ancienne valeur 2000 datait du budget en F CFA
  durationDays: 5,
  startMode: "now",
  startAt: "",
  continuous: false,
  campaignId: null,
};

export function destinationUrlForProduct(product: ChariowProductLite | null | undefined): string {
  if (!product?.url) return "";
  if (!product.urlIsFallback || !/^prd_[a-z0-9]+$/i.test(product.id)) return product.url;
  try {
    const storeUrl = new URL(product.url);
    if (storeUrl.protocol === "https:" && storeUrl.pathname === "/" && !storeUrl.username && !storeUrl.password) {
      return new URL(`/${product.id}`, storeUrl.origin).toString();
    }
  } catch {
    return product.url;
  }
  return product.url;
}

/** Select a catalog product without carrying a previous product's destination link forward. */
/** Changer de produit réinitialise tout ce qui vient de l'ancien produit (lien, nom de l'ensemble et
 *  de la pub, visuel/carrousel, texte, titre) : l'étape 2 les repré-remplit avec les données du nouveau
 *  produit. Les réglages (audience, lieux, budget, durée, bouton, Advantage+, comptes) sont conservés,
 *  ce qui permet de dupliquer une campagne avec un autre produit. */
/** Image de couverture du produit (boutique) utilisable comme visuel : HTTPS uniquement. */
export function coverImageForProduct(product: Pick<ChariowProductLite, "image">): string {
  const image = typeof product.image === "string" ? product.image.trim() : "";
  return image.startsWith("https://") ? image : "";
}

export function wizardStateForProductSelection(state: WizardState, product: ChariowProductLite): WizardState {
  if (state.product?.id === product.id) return { ...state, product };
  return {
    ...state,
    product,
    destinationUrl: destinationUrlForProduct(product),
    adSetName: "",
    adName: "",
    mediaUrl: coverImageForProduct(product),
    carouselUrls: [],
    carouselSaved: false,
    adText: "",
    title: "",
  };
}

/** Liste des pays proposés par le widget de recherche d'audience (voir lib/geo/countries.ts). */
export const COUNTRY_OPTIONS = WORLD_COUNTRIES.map((c) => ({ code: c.code, label: c.label }));

/** Dérive les codes pays associés aux lieux. Un groupe Meta peut légitimement
 *  ne pas avoir de codes individuels : le groupe est alors stocké séparément. */
export function deriveCountries(locations: GeoLocation[]): string[] {
  const codes = Array.from(new Set(locations.flatMap((location) => location.type === "country_group" ? location.countryCodes ?? [] : [location.countryCode]).filter(Boolean)));
  return codes.length ? codes : [];
}

/** Construit le payload de ciblage géographique détaillé (pays/groupes/régions/villes)
 *  envoyé à la création du brouillon, pour que Meta puisse cibler des
 *  villes/régions précises au lancement (voir lib/meta/campaigns.ts). TikTok
 *  ignore ce payload et continue de cibler uniquement par pays. */
export function buildGeoTargeting(locations: GeoLocation[]) {
  return {
    countries: deriveCountries(locations),
    country_groups: locations.filter((location) => location.type === "country_group").map((location) => location.key),
    regions: locations.filter((l) => l.type === "region").map((l) => ({ key: l.key, name: l.name })),
    cities: locations.filter((l) => l.type === "city").map((l) => ({ key: l.key, name: l.name, radius: 25, distance_unit: "mile" as const })),
  };
}

export function buildMetaTargeting(state: Pick<WizardState, "metaGender" | "metaInterests"> & Partial<Pick<WizardState, "metaLocales">>) {
  return { gender: state.metaGender, interests: state.metaInterests, locales: state.metaLocales ?? [] };
}

/** Reconstruit les lieux ciblés d'une campagne existante (régions/villes si
 *  enregistrées, sinon les pays). */
export function locationsFromCampaign(campaign: EditableCampaign): GeoLocation[] {
  const geo = campaign.geo_targeting;
  const countryGroups = (geo?.country_groups ?? []).filter(isMetaCountryGroup);
  const rawCountryCodes = geo?.countries?.length ? geo.countries : campaign.countries?.length ? campaign.countries : countryGroups.length ? [] : ["BJ"];
  const countryCodes = rawCountryCodes.map((code) => code.toUpperCase());
  const fallbackCountry = countryCodes[0] ?? "BJ";
  const locations: GeoLocation[] = [
    ...countryGroups.map((group) => ({ key: group, name: metaCountryGroupLabel(group, "fr") ?? group, type: "country_group" as const })),
    ...(geo?.regions ?? []).map((r) => ({ key: r.key, name: r.name, type: "region" as const, countryCode: fallbackCountry })),
    ...(geo?.cities ?? []).map((c) => ({ key: c.key, name: c.name, type: "city" as const, countryCode: fallbackCountry })),
  ];
  if (!locations.length) {
    return countryCodes.map((code) => ({ key: code, name: COUNTRY_OPTIONS.find((c) => c.code === code)?.label ?? code, type: "country" as const, countryCode: code }));
  }
  return locations;
}

/** État initial du wizard pré-rempli avec une campagne existante. */
export function wizardStateFromCampaign(campaign: EditableCampaign, storeId: string): WizardState {
  const locations = locationsFromCampaign(campaign);
  const productId = typeof campaign.product_id === "string" ? campaign.product_id.trim() : "";
  return {
    ...DEFAULT_WIZARD_STATE,
    storeId,
    // Certaines campagnes historiques n'ont pas de produit lié : ne pas
    // fabriquer un objet incomplet, afin que le wizard demande une sélection.
    product: productId ? { id: productId, name: campaign.product_name ?? "", description: null, price: null, currency: null, image: null } : null,
    platform: campaign.platform,
    objective: (campaign.objective as Objective) ?? "sales",
    adSetName: campaign.ad_set_name ?? "",
    adName: campaign.ad_name ?? "",
    mediaUrl: campaign.media_url ?? "",
    carouselUrls: Array.isArray(campaign.carousel_urls) ? campaign.carousel_urls.filter((url): url is string => typeof url === "string") : [],
    carouselSaved: Array.isArray(campaign.carousel_urls) && campaign.carousel_urls.length > 0,
    adText: campaign.ad_text ?? "",
    title: campaign.title ?? "",
    destinationUrl: campaign.destination_url ?? "",
    // Campagne créée avant ce réglage (colonne vide) : elle partait avec LEARN_MORE, on le garde.
    callToAction: normalizeMetaCta(campaign.call_to_action) ?? LEGACY_META_CTA,
    advantageCreative: campaign.advantage_creative ?? DEFAULT_WIZARD_STATE.advantageCreative,
    advantageAudience: campaign.advantage_audience ?? DEFAULT_WIZARD_STATE.advantageAudience,
    metaAdAccountId: campaign.meta_ad_account_id ?? undefined,
    tiktokAdAccountId: campaign.tiktok_ad_account_id ?? undefined,
    pinterestAdAccountId: campaign.pinterest_ad_account_id ?? undefined,
    metaPageId: campaign.meta_page_id ?? undefined,
    locations,
    countries: deriveCountries(locations),
    minAge: campaign.min_age ?? DEFAULT_WIZARD_STATE.minAge,
    maxAge: (campaign.advantage_audience ?? DEFAULT_WIZARD_STATE.advantageAudience) ? 65 : campaign.max_age ?? DEFAULT_WIZARD_STATE.maxAge,
    metaGender: campaign.meta_targeting?.gender === "male" || campaign.meta_targeting?.gender === "female" ? campaign.meta_targeting.gender : null,
    metaInterests: Array.isArray(campaign.meta_targeting?.interests) ? campaign.meta_targeting.interests : [],
    metaLocales: Array.isArray(campaign.meta_targeting?.locales) ? campaign.meta_targeting.locales : [],
    dailyBudget: Number(campaign.daily_budget) || DEFAULT_WIZARD_STATE.dailyBudget,
    durationDays: campaign.duration_days || DEFAULT_WIZARD_STATE.durationDays,
    // Un début programmé déjà passé n'a plus de sens : la campagne repart en lancement immédiat.
    ...(campaign.start_at && new Date(campaign.start_at).getTime() > Date.now()
      ? { startMode: "scheduled" as const, startAt: isoToLocalInput(campaign.start_at) }
      : { startMode: "now" as const, startAt: "" }),
    continuous: campaign.is_continuous === true,
    campaignId: campaign.id,
    editingCampaignId: campaign.id,
  };
}

/** État initial du wizard pour DUPLIQUER une campagne : mêmes valeurs que l'original (produit,
 *  visuel, texte, audience, budget, bouton, réglages Advantage+…), mais aucun lien avec lui —
 *  sans `campaignId` ni `editingCampaignId`, l'étape 4 crée un nouveau brouillon (POST) et
 *  l'original n'est jamais modifié ni supprimé. Le `utm_campaign` de l'original est retiré du
 *  lien de destination pour que les ventes de la copie ne lui soient pas attribuées. */
export function wizardStateForDuplicate(campaign: EditableCampaign, storeId: string): WizardState {
  const copy = wizardStateFromCampaign(campaign, storeId);
  return {
    ...copy,
    destinationUrl: stripVendeoCampaignTracking(copy.destinationUrl, campaign.id),
    campaignId: null,
    editingCampaignId: null,
  };
}
