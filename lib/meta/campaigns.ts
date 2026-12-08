import { describeMetaAccountStatus, isMetaAccountStatusBlocking, META_GRAPH_BASE_URL } from "./api";
import { createMetaGraphError, fetchMetaGraph } from "./graph";
import { isOwnCloudinaryUrl, prepareMetaPlacementImages } from "./ad-image";
import { buildPlacementCreativeParams, placementVariantsEnabled } from "./placement-spec";
import { LEGACY_META_CTA, normalizeMetaCta } from "./cta";
import { buildCarouselObjectStorySpec, type CarouselCard } from "./carousel";
import { buildMetaAudienceFields } from "@/lib/ad-campaigns/meta-targeting";
import { isMetaCountryGroup } from "@/lib/ad-campaigns/geo";
import { expandContinentCountries, isExpandedContinent } from "@/lib/geo/continents";

type GraphResponse = Record<string, unknown>;

function describeGraphError(json: GraphResponse, status: number): string {
  const error = (json.error as GraphResponse | undefined) ?? undefined;
  if (!error) return `Meta request failed (${status})`;
  const parts: string[] = [];
  const title = typeof error.error_user_title === "string" ? error.error_user_title : null;
  const userMsg = typeof error.error_user_msg === "string" ? error.error_user_msg : null;
  const message = typeof error.message === "string" ? error.message : null;
  // error_user_title/error_user_msg (quand Meta les fournit) expliquent concrètement
  // quel champ pose problème et pourquoi — message seul (ex: "Invalid parameter")
  // ne l'indique jamais. On les préfère donc, en gardant message en repli/complément.
  if (title || userMsg) {
    if (title) parts.push(title);
    if (userMsg && userMsg !== title) parts.push(userMsg);
  } else if (message) {
    parts.push(message);
  } else {
    parts.push(`Meta request failed (${status})`);
  }
  if (typeof error.error_subcode === "number") parts.push(`(subcode ${error.error_subcode})`);
  if (typeof error.fbtrace_id === "string") parts.push(`[fbtrace_id: ${error.fbtrace_id}]`);
  return parts.join(" — ");
}

/**
 * Vrai si le message d'erreur Graph indique que l'objet (campagne, ad set ou
 * annonce) n'existe plus côté Meta — supprimé directement depuis Meta Ads
 * Manager, ou déjà supprimé par un appel précédent (delete idempotent). Utilisé
 * pour garder Vendeo synchronisé dans les deux sens avec Meta : suppression
 * côté Meta → suppression de la campagne côté Vendeo (cron + vérif de statut).
 */
export function isMetaObjectMissingError(message: string): boolean {
  // Graph's common "Unsupported get request" response combines "does not exist"
  // with possible missing permissions. That is not proof of deletion.
  if (/cannot be loaded|missing permissions|permission denied|access denied|does not support|unsupported get request/i.test(message)) return false;
  return /does not exist|has been deleted/i.test(message);
}

async function graphPost(path: string, accessToken: string, params: Record<string, string>) {
  const body = new URLSearchParams({ ...params, access_token: accessToken });
  const response = await fetchMetaGraph(`${META_GRAPH_BASE_URL}/${path}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  const json = await response.json().catch(() => ({})) as GraphResponse;
  if (!response.ok || json.error || (typeof json.id !== "string" && json.success !== true)) {
    throw createMetaGraphError(json.error, response.status, describeGraphError(json, response.status));
  }
  return json;
}

async function graphGet(path: string, accessToken: string, fields: string) {
  const url = new URL(`${META_GRAPH_BASE_URL}/${path}`);
  url.searchParams.set("fields", fields);
  url.searchParams.set("access_token", accessToken);
  const response = await fetchMetaGraph(url.toString());
  const json = await response.json().catch(() => ({})) as GraphResponse;
  if (!response.ok || json.error) {
    throw createMetaGraphError(json.error, response.status, describeGraphError(json, response.status));
  }
  return json;
}

/**
 * Supprime un objet Meta (campagne, ad set ou annonce — la suppression d'une
 * campagne entraîne côté Meta celle de ses ad sets/annonces). Contrairement à un
 * simple passage à PAUSED, c'est irréversible : utilisé uniquement quand
 * l'utilisateur supprime explicitement la campagne depuis Vendeo.
 */
async function graphDelete(path: string, accessToken: string) {
  const url = new URL(`${META_GRAPH_BASE_URL}/${path}`);
  url.searchParams.set("access_token", accessToken);
  const response = await fetchMetaGraph(url.toString(), { method: "DELETE" });
  const json = await response.json().catch(() => ({})) as GraphResponse;
  if (!response.ok || json.error || json.success !== true) {
    throw createMetaGraphError(json.error, response.status, describeGraphError(json, response.status));
  }
  return json;
}

export async function createMetaCampaign(input: {
  accountId: string;
  accessToken: string;
  name: string;
  objective: "sales" | "traffic" | "engagement" | "leads";
  dailyBudget: number;
  status?: "ACTIVE" | "PAUSED";
}) {
  // Meta keeps its objective names separate from the simpler Vendeo labels.
  const objective = input.objective === "sales" ? "OUTCOME_SALES" : input.objective === "traffic" ? "OUTCOME_TRAFFIC" : input.objective === "leads" ? "OUTCOME_LEADS" : "OUTCOME_ENGAGEMENT";
  const campaign = await graphPost(`${input.accountId}/campaigns`, input.accessToken, {
    name: input.name.slice(0, 200),
    objective,
    // PAUSED par défaut : on crée d'abord la campagne (et l'adset/l'ad qui suivent)
    // sans jamais dépenser un centime, pour vérifier que Meta accepte bien la
    // création avant de demander le paiement. C'est seulement au moment
    // d'activateMetaCampaign() (après paiement confirmé) que le statut passe à
    // ACTIVE — c'est ce basculement, et lui seul, qui soumet la campagne à la
    // modération de Meta et démarre la diffusion.
    status: input.status ?? "PAUSED",
    special_ad_categories: "[]",
    // Requis par Meta (Graph API v24.0+, voir changelog) dès qu'aucun budget n'est
    // défini au niveau de la campagne (ici chaque ad set porte son propre
    // daily_budget, pas de CBO) : sans ce champ, Meta refuse la création
    // (subcode 4834011). Doit être envoyé ICI, sur POST .../campaigns — un premier
    // correctif l'avait envoyé par erreur sur POST .../adsets, ce qui ne suffit pas.
    // "false" car on ne veut pas que les ad sets d'une même campagne partagent 20%
    // de leur budget entre eux.
    is_adset_budget_sharing_enabled: "false",
  });
  return { id: String(campaign.id), objective };
}

export interface MetaGeoTargeting {
  countries: string[];
  country_groups?: string[];
  regions?: { key: string; name?: string }[];
  cities?: { key: string; name?: string; radius?: number; distance_unit?: string }[];
}

/**
 * Nom de l'annonceur exigé par Meta (Digital Services Act, subcode 3858081 :
 * « Aucun annonceur indiqué »). Meta demande dsa_beneficiary (qui bénéficie de
 * la pub) et dsa_payor (qui la paie) sur chaque ad set. On utilise le nom
 * fourni par l'appelant, sinon le nom du compte publicitaire lu via l'API Graph
 * (business_name en priorité, puis name). Retourne null si rien n'est trouvé :
 * on n'envoie alors pas les champs, comme avant.
 */
async function resolveAdvertiserName(accountId: string, accessToken: string, explicit?: string): Promise<string | null> {
  const given = explicit?.trim();
  if (given) return given.slice(0, 200);
  try {
    const json = await graphGet(accountId, accessToken, "business_name,name");
    const businessName = typeof json.business_name === "string" ? json.business_name.trim() : "";
    const accountName = typeof json.name === "string" ? json.name.trim() : "";
    const found = businessName || accountName;
    return found ? found.slice(0, 200) : null;
  } catch {
    return null;
  }
}

/**
 * Contrôle après création : relit l'ad set chez Meta et vérifie qu'une campagne Ventes optimise bien
 * sur l'achat du site (OFFSITE_CONVERSIONS + événement PURCHASE + emplacement « site web »).
 * Si Meta a appliqué autre chose (par ex. « conversations » = messagerie), la campagne est supprimée
 * et une erreur claire est renvoyée, pour ne jamais diffuser une pub mal réglée.
 * Ne bloque que sur une valeur renvoyée par Meta ET différente de ce qui est attendu : une lecture
 * impossible ou un champ absent ne fait pas échouer le lancement.
 */
async function assertSalesAdSetOnPurchase(input: { adSetId: string; campaignId: string; accessToken: string }) {
  let json: GraphResponse;
  try {
    json = await graphGet(input.adSetId, input.accessToken, "optimization_goal,destination_type,promoted_object");
  } catch (error) {
    console.error("createMetaAdSet: relecture de l'ad set impossible, contrôle ignoré", error instanceof Error ? error.message : error);
    return;
  }
  const goal = typeof json.optimization_goal === "string" ? json.optimization_goal : "";
  const destination = typeof json.destination_type === "string" ? json.destination_type : "";
  const promoted = (json.promoted_object ?? null) as { custom_event_type?: unknown } | null;
  const event = typeof promoted?.custom_event_type === "string" ? promoted.custom_event_type : "";
  const wrong = (goal && goal !== "OFFSITE_CONVERSIONS") || (destination && destination !== "WEBSITE") || (event && event !== "PURCHASE");
  if (!wrong) return;
  console.error("createMetaAdSet: l'ad set Ventes n'est pas réglé sur l'achat du site", { adSetId: input.adSetId, goal, destination, event });
  try {
    await graphDelete(input.campaignId, input.accessToken);
  } catch (cleanupError) {
    console.error("createMetaAdSet: suppression de la campagne mal réglée impossible", cleanupError instanceof Error ? cleanupError.message : cleanupError);
  }
  throw new Error(
    `Meta a réglé l'ensemble de publicités sur « ${goal || "?"} » (emplacement : ${destination || "non précisé"}, événement : ${event || "aucun"}) ` +
      "au lieu de l'achat sur ton site (conversions + Achat). La campagne a été annulée : rien n'est diffusé ni dépensé."
  );
}

async function assertAdSetOnWebsite(input: { adSetId: string; campaignId: string; accessToken: string }) {
  let json: GraphResponse;
  try {
    json = await graphGet(input.adSetId, input.accessToken, "destination_type");
  } catch (error) {
    console.error("createMetaAdSet: relecture de la destination impossible, contrôle ignoré", error instanceof Error ? error.message : error);
    return;
  }
  const destination = typeof json.destination_type === "string" ? json.destination_type : "";
  if (!destination || destination === "WEBSITE") return;
  console.error("createMetaAdSet: l'ad set n'est pas réglé sur le site", { adSetId: input.adSetId, destination });
  try {
    await graphDelete(input.campaignId, input.accessToken);
  } catch (cleanupError) {
    console.error("createMetaAdSet: suppression de la campagne mal réglée impossible", cleanupError instanceof Error ? cleanupError.message : cleanupError);
  }
  throw new Error(`Meta a réglé la destination sur « ${destination} » au lieu du site web. La campagne a été annulée : rien n'est diffusé ni dépensé.`);
}

export async function createMetaAdSet(input: {
  accountId: string;
  accessToken: string;
  campaignId: string;
  name: string;
  dailyBudget: number;
  countries: string[];
  /** Ciblage précis (régions/villes) choisi via le widget de recherche d'audience.
   *  Quand présent et non vide, prime sur `countries` pour geo_locations — sinon
   *  Meta cible les pays entiers (comportement historique). */
  geoTargeting?: MetaGeoTargeting | null;
  minAge: number;
  maxAge: number;
  status?: "ACTIVE" | "PAUSED";
  /** Nom de la personne ou de l'organisation promue (annonceur / payeur, exigé
   *  par Meta au titre du DSA). Si absent, on lit le nom du compte publicitaire. */
  advertiserName?: string;
  objective?: "sales" | "traffic" | "engagement" | "leads";
  pixelId?: string | null;
  endTime?: string | null;
  /** Début programmé (ISO). Absent = la diffusion démarre dès l'activation. Un début passé ou trop proche est ignoré par l'appelant. */
  startTime?: string | null;
  /** Audience Advantage+ : Meta peut élargir l'audience au-delà du ciblage (âge, centres d'intérêt).
   *  Désactivée par défaut pour garder exactement l'âge et les lieux choisis. */
  advantageAudience?: boolean;
  /** Ciblage Meta facultatif : intérêt(s) provenant de la recherche Meta et genre choisi. */
  interests?: Array<{ id: string; name: string }>;
  gender?: "male" | "female" | null;
  /** Langues d’interface ciblées (identifiants Meta « locales »). Vide = toutes les langues. */
  locales?: Array<{ key: number; name: string }>;
}) {
  const allGroups = (input.geoTargeting?.country_groups ?? []).filter(isMetaCountryGroup);
  // Afrique/Europe : groupes natifs Meta ; les autres continents sont développés en liste de pays.
  const countryGroups = allGroups.filter((group) => !isExpandedContinent(group));
  const continentCountries = expandContinentCountries(allGroups);
  const hasPreciseTargeting = !!(input.geoTargeting && (allGroups.length > 0 || (input.geoTargeting.regions?.length ?? 0) > 0 || (input.geoTargeting.cities?.length ?? 0) > 0));
  const geoLocations: Record<string, unknown> = hasPreciseTargeting
    ? {
        // Meta exige un objet par entrée ({key}), avec radius/distance_unit pour
        // les villes (rayon indicatif de 25 miles autour du centre-ville, cohérent
        // avec ce que propose Meta Ads Manager par défaut pour un ciblage ville).
        ...(input.geoTargeting!.countries.length || continentCountries.length ? { countries: Array.from(new Set([...input.geoTargeting!.countries, ...continentCountries])) } : {}),
        ...(countryGroups.length ? { country_groups: countryGroups } : {}),
        ...(input.geoTargeting!.regions?.length ? { regions: input.geoTargeting!.regions.map((r) => ({ key: r.key })) } : {}),
        ...(input.geoTargeting!.cities?.length ? { cities: input.geoTargeting!.cities.map((c) => ({ key: c.key, radius: c.radius ?? 25, distance_unit: c.distance_unit ?? "mile" })) } : {}),
      }
    : { countries: input.countries };

  const targeting: Record<string, unknown> = {
    geo_locations: geoLocations,
    age_min: input.minAge,
    age_max: input.advantageAudience ? 65 : input.maxAge,
    // Requis par Meta (Graph API v23.0+, subcode 1870227) dès que l'âge min/max
    // n'est pas la config par défaut : il faut dire explicitement si l'audience
    // Advantage+ (élargissement automatique de l'audience par l'IA de Meta) est
    // activée. 0 (défaut) = désactivée, pour garder exactement l'âge/pays choisis par
    // l'utilisateur ; 1 = Meta peut élargir l'audience (choix « Audience Advantage+ »
    // à l'étape 3 du wizard).
    // (Ne concerne QUE l'audience : l'Advantage+ créative, lui, se règle sur la
    // créative — voir ADVANTAGE_CREATIVE_FEATURES plus bas.)
    targeting_automation: { advantage_audience: input.advantageAudience ? 1 : 0 },
  };
  Object.assign(targeting, buildMetaAudienceFields({ gender: input.gender ?? null, interests: input.interests ?? [], locales: input.locales ?? [] }));
  // Omit publisher_platforms and per-placement positions: Meta selects eligible placements automatically.

  const objective = input.objective ?? "traffic";
  if (objective === "sales" && !input.pixelId) throw new Error("Un pixel Meta configuré sur Chariow est requis pour optimiser une campagne de ventes.");
  const params: Record<string, string> = {
    name: input.name.slice(0, 200),
    campaign_id: input.campaignId,
    daily_budget: String(Math.round(input.dailyBudget * 100)),
    billing_event: "IMPRESSIONS",
    optimization_goal: objective === "sales" ? "OFFSITE_CONVERSIONS" : objective === "traffic" ? "LANDING_PAGE_VIEWS" : "LINK_CLICKS",
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    targeting: JSON.stringify(targeting),
    status: input.status ?? "PAUSED",
  };
  if (objective === "sales" && input.pixelId) params.promoted_object = JSON.stringify({ pixel_id: input.pixelId, custom_event_type: "PURCHASE" });
  if (input.startTime) params.start_time = input.startTime;
  if (input.endTime) {
    // Avec un budget quotidien, Meta exige une diffusion d'au moins 24 h (subcode
    // 1487793 : « Calendrier de campagne trop court »). Une durée de 1 jour calculée
    // comme « maintenant + 24 h » tombait juste en dessous, car le début réel chez
    // Meta est postérieur de quelques secondes. On garantit donc au moins 25 h
    // (marge d'1 h) ; les durées plus longues ne sont pas modifiées.
    const requestedEnd = new Date(input.endTime).getTime();
    // Avec un début programmé, les 25 h minimales se comptent depuis ce début.
    const startMs = input.startTime ? new Date(input.startTime).getTime() : NaN;
    const minimumEnd = Math.max(Date.now(), Number.isFinite(startMs) ? startMs : 0) + 25 * 60 * 60 * 1000;
    params.end_time = Number.isFinite(requestedEnd) ? new Date(Math.max(requestedEnd, minimumEnd)).toISOString() : input.endTime;
  }
  // Annonceur / payeur (DSA) : sans ces deux champs Meta refuse l'ad set avec
  // « Aucun annonceur indiqué » (subcode 3858081), même si un compte publicitaire
  // est bien sélectionné dans Vendeo — ce champ est distinct du compte pub.
  const advertiserName = await resolveAdvertiserName(input.accountId, input.accessToken, input.advertiserName);
  if (advertiserName) {
    params.dsa_beneficiary = advertiserName;
    params.dsa_payor = advertiserName;
  }

  // Destination explicite : le site web. Ne jamais retenter sans ce champ, car
  // Meta pourrait alors interpréter une publicité WhatsApp comme une annonce de
  // conversation au lieu d'un lien vers la boutique.
  const adsetsPath = `${input.accountId}/adsets`;
  const adSet = await graphPost(adsetsPath, input.accessToken, { ...params, destination_type: "WEBSITE" });

  // Ventes : contrôle après création que l'ad set optimise bien sur l'achat du site.
  if (objective === "sales") {
    await assertSalesAdSetOnPurchase({ adSetId: String(adSet.id), campaignId: input.campaignId, accessToken: input.accessToken });
  } else {
    await assertAdSetOnWebsite({ adSetId: String(adSet.id), campaignId: input.campaignId, accessToken: input.accessToken });
  }
  return adSet;
}

/**
 * Advantage+ créative : améliorations automatiques du contenu publicitaire
 * (recommandation « Améliorations du contenu publicitaire Advantage+ » du Score
 * d'opportunité de Meta). Depuis l'API Marketing v22.0, l'ancien bundle
 * standard_enhancements n'existe plus : chaque fonction s'active séparément via
 * degrees_of_freedom_spec.creative_features_spec (enroll_status OPT_IN).
 *
 * Correspondance avec les libellés d'Ads Manager :
 * - image_touchups      → « Retouches visuelles » (recadrage/expansion, sans IA générative)
 * - text_optimizations  → « Améliorations du texte » (sans IA générative)
 * - image_templates     → « Ajouter des superpositions » (générée par IA)
 * Source : developers.facebook.com → Get Started with Advantage+ Creative.
 */
const ADVANTAGE_CREATIVE_FEATURES = ["image_touchups", "text_optimizations", "image_templates"] as const;

function advantageCreativeSpec(): string {
  const creativeFeaturesSpec: Record<string, { enroll_status: "OPT_IN" }> = {};
  for (const feature of ADVANTAGE_CREATIVE_FEATURES) creativeFeaturesSpec[feature] = { enroll_status: "OPT_IN" };
  return JSON.stringify({ creative_features_spec: creativeFeaturesSpec });
}

export async function createMetaCreative(input: {
  accountId: string;
  accessToken: string;
  name: string;
  pageId: string;
  link: string;
  message: string;
  headline: string;
  imageUrl: string;
  /** Hash d'une image déjà envoyée à Meta (POST /adimages) : utilisé à la place de l'URL, que Meta n'arrive pas toujours à télécharger. */
  imageHash?: string;
  /** Active les améliorations Advantage+ créative (voir ADVANTAGE_CREATIVE_FEATURES).
   *  Désactivé par défaut : seuls les appelants qui le demandent explicitement en profitent. */
  advantageCreative?: boolean;
  /** Type du bouton d'appel à l'action (voir lib/meta/cta.ts). Valeur inconnue ou absente : LEARN_MORE, comme avant. */
  callToAction?: string | null;
}) {
  const callToAction = normalizeMetaCta(input.callToAction) ?? LEGACY_META_CTA;
  // Variantes par placement (4:5 fils d'actualité + 9:16 Stories/Reels) : opt-in via
  // META_PLACEMENT_VARIANTS=1 et uniquement pour nos images Cloudinary. Au moindre refus de Meta
  // (ou si une variante est illisible), on retombe sur la créative à image unique ci-dessous.
  if (placementVariantsEnabled() && isOwnCloudinaryUrl(input.imageUrl, process.env.CLOUDINARY_CLOUD_NAME)) {
    try {
      const variants = await prepareMetaPlacementImages({ accountId: input.accountId, accessToken: input.accessToken, imageUrl: input.imageUrl });
      if (variants) {
        return await graphPost(`${input.accountId}/adcreatives`, input.accessToken, {
          name: input.name.slice(0, 200),
          ...buildPlacementCreativeParams({ pageId: input.pageId, link: input.link, message: input.message, headline: input.headline, callToAction, ...variants }),
        });
      }
    } catch (error) {
      console.error("createMetaCreative: créative par placement refusée, repli sur l'image unique", error instanceof Error ? error.message : error);
    }
  }
  const params: Record<string, string> = {
    name: input.name.slice(0, 200),
    // Dans link_data, le champ pour une image par URL s'appelle "picture", pas
    // "image_url" — "image_url" n'existe que dans video_data/photo_data et Meta
    // le refuse ici (subcode 1443050 : "Utilisation d'un champ non pris en
    // charge dans object_story_spec").
    object_story_spec: JSON.stringify({ page_id: input.pageId, link_data: { link: input.link, message: input.message, name: input.headline, ...(input.imageHash ? { image_hash: input.imageHash } : { picture: input.imageUrl }), call_to_action: { type: callToAction, value: { link: input.link } } } }),
  };
  if (input.advantageCreative) {
    try {
      return await graphPost(`${input.accountId}/adcreatives`, input.accessToken, { ...params, degrees_of_freedom_spec: advantageCreativeSpec() });
    } catch (error) {
      // Filet de sécurité : si Meta refuse ce réglage (nom de champ, éligibilité…),
      // on ne bloque pas le lancement — on recrée la créative sans Advantage+.
      // Si le problème venait d'autre chose (image, page…), le second appel
      // renverra la même erreur, qui remontera normalement à l'utilisateur.
      const message = error instanceof Error ? error.message : "Erreur inconnue.";
      console.error("createMetaCreative: Advantage+ créative refusé par Meta, nouvel essai sans", message);
    }
  }
  return graphPost(`${input.accountId}/adcreatives`, input.accessToken, params);
}

/** Créative carrousel : une carte par image (la première est l'image principale de la publicité). */
export async function createMetaCarouselCreative(input: {
  accountId: string;
  accessToken: string;
  name: string;
  pageId: string;
  link: string;
  message: string;
  headline: string;
  cards: CarouselCard[];
  callToAction?: string | null;
}) {
  const callToAction = normalizeMetaCta(input.callToAction) ?? LEGACY_META_CTA;
  const spec = { pageId: input.pageId, link: input.link, message: input.message, headline: input.headline, callToAction, cards: input.cards };
  const path = `${input.accountId}/adcreatives`;
  // Le bouton est envoyé sur chaque carte ET au niveau de l'annonce (c'est ce dernier qu'Ads Manager affiche
  // comme « bouton d'appel à l'action »). Si Meta refuse le champ au niveau de l'annonce, on retombe sur
  // l'ancien format (bouton par carte uniquement) pour ne jamais bloquer le lancement.
  try {
    return await graphPost(path, input.accessToken, {
      name: input.name.slice(0, 200),
      object_story_spec: JSON.stringify(buildCarouselObjectStorySpec({ ...spec, withTopLevelCallToAction: true })),
    });
  } catch (error) {
    console.error("createMetaCarouselCreative: bouton au niveau de l'annonce refusé par Meta, nouvel essai avec le bouton par carte seulement", error instanceof Error ? error.message : error);
    return graphPost(path, input.accessToken, {
      name: input.name.slice(0, 200),
      object_story_spec: JSON.stringify(buildCarouselObjectStorySpec(spec)),
    });
  }
}

export async function createMetaAd(input: { accountId: string; accessToken: string; name: string; adsetId: string; creativeId: string; status?: "ACTIVE" | "PAUSED" }) {
  return graphPost(`${input.accountId}/ads`, input.accessToken, { name: input.name.slice(0, 200), adset_id: input.adsetId, creative: JSON.stringify({ creative_id: input.creativeId }), status: input.status ?? "PAUSED" });
}

/**
 * Demande à Meta l'aperçu de chaque fonction Advantage+ créative sur une annonce
 * existante. La doc Meta demande de créer l'annonce en PAUSED, de passer par
 * l'aperçu, puis de l'activer quand la créative utilise une fonction générée par
 * IA (ici image_templates). Best-effort : une erreur d'aperçu ne bloque jamais.
 */
async function previewMetaAdFeatures(input: { adId: string; accessToken: string }) {
  await Promise.all(
    ADVANTAGE_CREATIVE_FEATURES.map(async (feature) => {
      try {
        const url = new URL(`${META_GRAPH_BASE_URL}/${input.adId}/previews`);
        url.searchParams.set("ad_format", "MOBILE_FEED_STANDARD");
        url.searchParams.set("creative_feature", feature);
        url.searchParams.set("access_token", input.accessToken);
        await fetchMetaGraph(url.toString());
      } catch {
        // l'aperçu est indicatif : on ignore
      }
    })
  );
}

/**
 * Crée l'annonce en PAUSED, demande l'aperçu des fonctions Advantage+ créative,
 * puis l'active — le parcours que la doc Meta impose quand des fonctions IA sont
 * activées sur la créative. À utiliser avec une créative créée via
 * createMetaCreative({ advantageCreative: true }). Même résultat final que
 * createMetaAd({ status: "ACTIVE" }) : une annonce ACTIVE.
 */
export async function publishMetaAdWithAdvantage(input: { accountId: string; accessToken: string; name: string; adsetId: string; creativeId: string; activate?: boolean }) {
  const ad = await createMetaAd({ ...input, status: "PAUSED" });
  const adId = String(ad.id);
  await previewMetaAdFeatures({ adId, accessToken: input.accessToken });
  if (input.activate !== false) await setMetaObjectStatus({ id: adId, accessToken: input.accessToken, status: "ACTIVE" });
  return ad;
}

/**
 * Basule le statut d'un objet Meta déjà créé (campagne, adset ou ad — l'API Graph
 * accepte "status" sur les trois types de nœud de la même façon). Utilisé pour
 * l'activation post-paiement : on ne recrée rien, on passe juste PAUSED → ACTIVE.
 */
export async function setMetaObjectStatus(input: { id: string; accessToken: string; status: "ACTIVE" | "PAUSED" }) {
  return graphPost(input.id, input.accessToken, { status: input.status });
}

/**
 * Active une campagne Meta déjà créée en PAUSED (campagne, adset et ad) : c'est ce
 * basculement — et seulement lui — qui soumet la publicité à la modération de Meta
 * et démarre la diffusion réelle. Appelé uniquement après confirmation du paiement.
 */
export async function activateMetaCampaign(input: { campaignId: string; adSetId: string; adId: string; accessToken: string }) {
  await setMetaObjectStatus({ id: input.campaignId, accessToken: input.accessToken, status: "ACTIVE" });
  await setMetaObjectStatus({ id: input.adSetId, accessToken: input.accessToken, status: "ACTIVE" });
  await setMetaObjectStatus({ id: input.adId, accessToken: input.accessToken, status: "ACTIVE" });
}

/**
 * Met en pause une campagne Meta (campagne, ad set et ad). Utilisé par le
 * pilotage automatique quand la campagne n'est pas rentable.
 */
export async function pauseMetaCampaign(input: { campaignId: string; adSetId: string; adId: string; accessToken: string }) {
  await setMetaObjectStatus({ id: input.campaignId, accessToken: input.accessToken, status: "PAUSED" });
  await setMetaObjectStatus({ id: input.adSetId, accessToken: input.accessToken, status: "PAUSED" });
  await setMetaObjectStatus({ id: input.adId, accessToken: input.accessToken, status: "PAUSED" });
}

/**
 * Supprime une campagne Meta (et, par cascade côté Meta, ses ad sets et
 * annonces) — utilisée quand l'utilisateur supprime la campagne depuis Vendeo,
 * pour rester synchronisé dans les deux sens avec Meta Ads Manager. Idempotent
 * en pratique : si la campagne a déjà été supprimée côté Meta (ex: par
 * l'utilisateur directement dans Meta Ads Manager), l'appelant doit traiter
 * une erreur "does not exist" (voir isMetaObjectMissingError) comme un succès.
 */
export async function deleteMetaCampaign(input: { campaignId: string; accessToken: string }) {
  await graphDelete(input.campaignId, input.accessToken);
}

/** Reads the owning Meta ad account before an irreversible campaign deletion. */
export async function getMetaCampaignAccountId(input: { campaignId: string; accessToken: string }) {
  const json = await graphGet(input.campaignId, input.accessToken, "id,account_id");
  const accountId = String(json.account_id ?? "");
  if (String(json.id ?? "") !== input.campaignId || !accountId) {
    throw new Error("Meta campaign ownership could not be verified");
  }
  return accountId;
}

/**
 * Rattache une nouvelle créative à une annonce déjà créée chez Meta, sans
 * recréer l'annonce elle-même. Utilisé pour relancer une publicité rejetée :
 * Meta ne redéclenche une revue que si le contenu (texte/visuel/lien) change —
 * remettre seulement le statut à ACTIVE ne suffit pas sur une annonce DISAPPROVED.
 */
export async function updateMetaAdCreative(input: { adId: string; accessToken: string; creativeId: string }) {
  return graphPost(input.adId, input.accessToken, { creative: JSON.stringify({ creative_id: input.creativeId }) });
}

/** Interroge Meta pour l'état effectif d'une annonce, qu'elle soit en revue ou déjà active. */
export async function getMetaAdReviewStatus(input: { adId: string; accessToken: string }) {
  const json = await graphGet(input.adId, input.accessToken, "effective_status,ad_review_feedback,created_time,updated_time");
  const effectiveStatus = String(json.effective_status ?? "");
  // Meta can report effective_status=ACTIVE before the first impression.
  // Return lifetime impressions plus ad revision timestamps; callers can use
  // the revision-aware delivery observation logic (not stale prior impressions).
  let impressions: number | null = null;
  if (effectiveStatus === "ACTIVE") {
    try {
      const insightsUrl = new URL(`${META_GRAPH_BASE_URL}/${input.adId}/insights`);
      insightsUrl.searchParams.set("fields", "impressions");
      insightsUrl.searchParams.set("date_preset", "maximum");
      insightsUrl.searchParams.set("limit", "100");
      insightsUrl.searchParams.set("access_token", input.accessToken);
      const response = await fetchMetaGraph(insightsUrl);
      const insights = await response.json().catch(() => ({}));
      if (response.ok && !insights.error && !insights.paging?.next && Array.isArray(insights.data)) {
        let total = 0;
        let valid = true;
        for (const row of insights.data as Array<Record<string, unknown>>) {
          const value = Number(row.impressions);
          if (!Number.isSafeInteger(value) || value < 0) { valid = false; break; }
          total += value;
        }
        if (valid) impressions = total;
      }
    } catch {
      // Inconclusive insights must not be treated as delivery.
    }
  }
  const createdTime = typeof json.created_time === "string" ? json.created_time : null;
  const updatedTime = typeof json.updated_time === "string" ? json.updated_time : null;
  return {
    effectiveStatus,
    feedback: (json.ad_review_feedback as Record<string, unknown> | null) ?? null,
    impressions,
    createdTime,
    updatedTime,
  };
}

/** Traduit l'état effectif Meta en état Vendeo, y compris les pauses après lancement. */
export function mapMetaEffectiveStatus(
  effectiveStatus: string,
  feedback: Record<string, unknown> | null,
  accountStatus?: number | null,
  impressions?: number | null,
): { status: "active" | "review" | "preparing" | "unknown" | "rejected" | "paused" | "archived" | "deleted"; error: string | null } | null {
  if (effectiveStatus === "DISAPPROVED" || effectiveStatus === "WITH_ISSUES") {
    // La forme exacte de ad_review_feedback varie selon le type de refus (global vs par ligne).
    // On prend le texte tel quel pour l'afficher à l'utilisateur, tronqué par sécurité.
    let reason = "Publicité refusée par Meta.";
    try {
      const flat = JSON.stringify(feedback ?? {});
      if (flat && flat !== "{}" && flat !== "null") reason = flat.slice(0, 480);
    } catch {
      // garde le message par défaut
    }
    return { status: "rejected", error: reason };
  }
  if (["ARCHIVED", "CAMPAIGN_ARCHIVED", "ADSET_ARCHIVED", "AD_ARCHIVED"].includes(effectiveStatus)) {
    return { status: "archived", error: `META_ARCHIVED:Meta indique que la publicité ou son ensemble/campagne est archived. L’historique est conservé.` };
  }
  if (["DELETED", "CAMPAIGN_DELETED", "ADSET_DELETED", "AD_DELETED"].includes(effectiveStatus)) {
    return { status: "deleted", error: `META_DELETED:Meta indique que la publicité ou son ensemble/campagne est deleted. L’historique est conservé.` };
  }
  const accountBlocked = isMetaAccountStatusBlocking(accountStatus);
  const accountReason = accountBlocked && accountStatus != null
    ? `Meta indique que le compte publicitaire est ${describeMetaAccountStatus(accountStatus)}. Vérifie sa facturation et son état dans Meta Ads Manager.`
    : null;
  if (effectiveStatus === "ACTIVE") {
    if (accountReason) return { status: "paused", error: accountReason };
    // This is Meta's effective switch, not a claim of fresh delivery. Missing
    // or unchanged insights cannot prove Preparing. Autopilot independently
    // requires fresh revision-aware delivery evidence before any activation.
    return { status: "active", error: null };
  }
  if (accountReason) return { status: "paused", error: accountReason };
  if (["PAUSED", "CAMPAIGN_PAUSED", "ADSET_PAUSED", "AD_PAUSED", "DISABLED", "CREDIT_CARD_NEEDED", "PENDING_BILLING_INFO"].includes(effectiveStatus)) {
    const accountDetail = accountStatus && accountStatus !== 1 ? ` (compte ${describeMetaAccountStatus(accountStatus)})` : "";
    const reason = effectiveStatus === "CREDIT_CARD_NEEDED" || effectiveStatus === "PENDING_BILLING_INFO"
      ? "Meta demande de vérifier les informations de facturation"
      : `Meta signale la publicité en pause (état ${effectiveStatus})`;
    return { status: "paused", error: `${reason}${accountDetail}. Vérifie le compte, la campagne, l’ensemble de publicités et la facturation dans Meta Ads Manager.` };
  }
  if (effectiveStatus === "PENDING_REVIEW") return { status: "review", error: null };
  if (["PREPARING", "PROCESSING", "IN_PROCESS", "PENDING_PROCESS", "PREAPPROVED"].includes(effectiveStatus)) {
    return { status: "preparing", error: null };
  }
  return { status: "unknown", error: null };
}
