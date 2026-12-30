import { NextResponse } from "next/server";
import { MIN_META_AD_AGE, MIN_AGE_ERROR_FR } from "@/lib/ad-campaigns/age";
import { requireUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { activateMetaCampaign, createMetaAd, createMetaAdSet, createMetaCampaign, createMetaCarouselCreative, createMetaCreative, deleteMetaCampaign, publishMetaAdWithAdvantage, updateMetaAdCreative } from "@/lib/meta/campaigns";
import { getMetaAccountFunding, describeMetaFundingIssue } from "@/lib/meta/api";
import { prepareMetaCreativeImage } from "@/lib/meta/ad-image";
import { createMetaVideoCreative, isVideoMediaUrl, prepareMetaCreativeVideo } from "@/lib/meta/ad-video";
import { parseCarouselUrls } from "@/lib/meta/carousel";
import { withVendeoCampaignTracking } from "@/lib/meta/tracking";
import { getMetaCampaignLifecycle } from "@/lib/meta/status";
import { launchTikTok } from "@/lib/tiktok/launch";
import { launchPinterest } from "@/lib/pinterest/api";
import { PINTEREST_TAG_REQUIRED_CODE, isPinterestConversionTagError, pinterestTagShortMessage } from "@/lib/pinterest/tag-help";
import { META_PIXEL_REQUIRED_CODE } from "@/lib/meta/pixel-help";
import { metaEndTime, scheduledStartForMeta } from "@/lib/ad-campaigns/schedule";

type Context = { params: Promise<{ id: string }> };

// Cette route envoie la campagne à Meta/TikTok — en ACTIVE directement, dès que
// l'utilisateur clique sur "Lancer la campagne" à l'étape 5. Il n'y a plus aucun
// paiement ni contrôle de solde avant l'envoi : le compte pub Meta/TikTok de
// l'utilisateur est facturé directement par la plateforme, pas par Vendeo.
//
// Si Meta/TikTok refuse la création, on garde le statut "draft" (avec
// external_error renseigné) pour que l'utilisateur puisse cliquer à nouveau sur
// "Réessayer" sans recommencer le wizard.
//
// Cas particulier (compatibilité) : si la campagne a déjà des identifiants
// externes (external_campaign_id/adset/ad) — c'est-à-dire qu'elle a déjà été
// créée chez Meta en PAUSED lors d'un essai précédent — on ne recrée rien
// (ce qui dupliquerait la campagne côté Meta) : on se contente de l'activer.
//
// Cas "rejected" (Meta a refusé la publicité après revue) : voir launchMeta,
// branche dédiée — Meta ne redéclenche une revue que si le contenu change, donc
// on ne peut pas se contenter de repasser le statut à ACTIVE comme pour "paid".
//
// Le lancement TikTok vit dans lib/tiktok/launch.ts (vérifications avant création,
// nettoyage en cas d'échec, support image et vidéo).
// Créative Meta de la campagne : image unique, carrousel quand des images supplémentaires ont été ajoutées,
// ou vidéo quand media_url est une vidéo (voir lib/meta/ad-video.ts).
// Chaque image est envoyée à Meta (image_hash) comme pour l'image unique ; les améliorations Advantage+ créative
// ne s'appliquent qu'à l'image unique.
async function createCampaignCreative(input: {
  userId: string;
  accountId: string;
  accessToken: string;
  name: string;
  pageId: string;
  link: string;
  headline: string;
  advantageCreative: boolean;
  campaign: { ad_text: string; media_url: string; carousel_urls?: unknown; call_to_action?: string | null };
  // Vidéo déjà envoyée à Meta et traitée (voir launchMeta) : évite de la renvoyer une seconde fois.
  preparedVideo?: { videoId: string; thumbnailUrl: string } | null;
}) {
  const { campaign } = input;
  if (isVideoMediaUrl(campaign.media_url)) {
    const video = input.preparedVideo ?? (await prepareMetaCreativeVideo({ accountId: input.accountId, accessToken: input.accessToken, videoUrl: campaign.media_url, name: input.name }));
    return createMetaVideoCreative({ accountId: input.accountId, accessToken: input.accessToken, name: input.name, pageId: input.pageId, link: input.link, message: campaign.ad_text, headline: input.headline, videoId: video.videoId, thumbnailUrl: video.thumbnailUrl, callToAction: campaign.call_to_action });
  }
  const extraUrls = parseCarouselUrls(campaign.carousel_urls, campaign.media_url);
  if (extraUrls.length >= 1) {
    const cards = await Promise.all([campaign.media_url, ...extraUrls].map(async (url) => ({
      url,
      hash: (await prepareMetaCreativeImage({ userId: input.userId, accountId: input.accountId, accessToken: input.accessToken, imageUrl: url })).imageHash,
    })));
    return createMetaCarouselCreative({ accountId: input.accountId, accessToken: input.accessToken, name: input.name, pageId: input.pageId, link: input.link, message: campaign.ad_text, headline: input.headline, cards, callToAction: campaign.call_to_action });
  }
  const preparedImage = await prepareMetaCreativeImage({ userId: input.userId, accountId: input.accountId, accessToken: input.accessToken, imageUrl: campaign.media_url });
  return createMetaCreative({ accountId: input.accountId, accessToken: input.accessToken, name: input.name, pageId: input.pageId, link: input.link, message: campaign.ad_text, headline: input.headline, imageUrl: campaign.media_url, imageHash: preparedImage.imageHash, advantageCreative: input.advantageCreative, callToAction: campaign.call_to_action });
}

export async function POST(request: Request, context: Context) {
  const { supabase, user, response } = await requireUser();
  if (!user) return response;
  if (process.env.VERCEL_ENV === "preview") {
    return NextResponse.json({ error: "Le lancement de campagnes est désactivé sur cette Preview. Aucune publicité n’a été envoyée." }, { status: 403 });
  }
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const { data: campaign, error: campaignError } = await supabase
    .from("ad_campaigns")
    .select("id,store_id,title,product_name,platform,objective,effective_objective,daily_budget,duration_days,start_at,is_continuous,countries,geo_targeting,meta_targeting,min_age,max_age,destination_url,ad_text,media_url,carousel_urls,call_to_action,advantage_creative,advantage_audience,status,external_error,meta_ad_account_id,meta_page_id,tiktok_ad_account_id,pinterest_ad_account_id,external_campaign_id,external_adset_id,external_ad_id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (campaignError) return NextResponse.json({ error: "Impossible de charger la campagne" }, { status: 500 });
  if (!campaign) return NextResponse.json({ error: "Campagne introuvable" }, { status: 404 });

  // Never reactivate the same Meta object after positive terminal evidence or
  // an inconclusive inventory result. This also catches legacy unmarked archived
  // errors already persisted before lifecycle markers existed.
  if (campaign.platform === "meta") {
    const lifecycle = getMetaCampaignLifecycle(campaign.status, campaign.external_error);
    if (lifecycle) return NextResponse.json({ error: lifecycle === "unavailable"
      ? "L’état de cette campagne est indisponible chez Meta. Elle ne peut pas être relancée."
      : "Cette campagne est archivée ou supprimée chez Meta. Crée une nouvelle campagne pour relancer." }, { status: 409 });
  }

  // Aucun paiement ni contrôle de solde : le lancement crée la campagne
  // directement chez Meta (le compte Meta de l'utilisateur est facturé par Meta).
  // "rejected" est autorisé ici pour permettre la relance après refus (voir plus
  // bas, branche dédiée dans launchMeta) : contrairement à "draft"/"paid", la
  // campagne existe déjà chez Meta mais a été désapprouvée après revue.
  if (!['draft', 'paid', 'rejected', 'paused', 'autopilot_paused'].includes(campaign.status)) {
    if (["review", "active"].includes(campaign.status)) return NextResponse.json({ campaign });
    return NextResponse.json({ error: "Cette campagne ne peut pas être lancée dans son état actuel." }, { status: 409 });
  }

  if (!campaign.media_url || !campaign.media_url.startsWith("https://")) {
    return NextResponse.json({ error: "Ajoute une image ou une vidéo avant de lancer la campagne" }, { status: 400 });
  }

  const result = campaign.platform === "tiktok"
    ? await launchTikTok(supabase, user.id, campaign, body)
    : campaign.platform === "pinterest"
      ? await launchPinterestCampaign(supabase, user.id, campaign, body)
      : await launchMeta(supabase, user.id, campaign, body);
  return result;
}

// Pinterest + objectif Ventes : Pinterest refuse la campagne tant que le compte n'a pas de balise
// (Pinterest Tag) qui remonte des conversions. On NE bascule JAMAIS en Trafic de notre propre
// initiative : on renvoie un 409 (code PINTEREST_TAG_REQUIRED) que l'interface transforme en
// explication + demande de confirmation. Le Trafic n'est lancé que si le client renvoie
// `confirm_traffic_fallback: true`. `objective` (choix de l'utilisateur) reste inchangé en base ;
// seul `effective_objective` reflète ce qui a réellement été envoyé à Pinterest.
async function launchPinterestCampaign(supabase: any, userId: string, campaign: any, body: any) {
  const accountId = typeof body?.pinterest_ad_account_id === "string" ? body.pinterest_ad_account_id : campaign.pinterest_ad_account_id;
  if (!accountId) return NextResponse.json({ error: "Sélectionne un compte Pinterest Ads" }, { status: 400 });
  const { data: account, error: accountError } = await supabase.from("pinterest_ad_accounts").select("id,pinterest_ad_account_id,pinterest_integration_id,is_active").eq("id", accountId).eq("user_id", userId).maybeSingle();
  if (accountError) return NextResponse.json({ error: "Impossible de vérifier le compte Pinterest" }, { status: 500 });
  if (!account?.is_active) return NextResponse.json({ error: "Le compte Pinterest sélectionné n’est plus actif" }, { status: 400 });
  const { data: integration } = await supabase.from("pinterest_integrations").select("access_token_encrypted").eq("id", account.pinterest_integration_id).eq("user_id", userId).maybeSingle();
  if (!integration) return NextResponse.json({ error: "Intégration Pinterest introuvable" }, { status: 404 });
  const askedSales = campaign.objective === "sales";
  const trafficConfirmed = askedSales && body?.confirm_traffic_fallback === true;
  const effectiveObjective = trafficConfirmed ? "traffic" : campaign.objective;
  try {
    const external = await launchPinterest({ adAccountId: account.pinterest_ad_account_id, accessToken: decryptSecret(integration.access_token_encrypted), name: campaign.title || campaign.product_name || "Campagne Vendeo", adText: campaign.ad_text, title: campaign.title || campaign.product_name || "Campagne Vendeo", link: campaign.destination_url, mediaUrl: campaign.media_url, dailyBudget: Number(campaign.daily_budget), durationDays: Number(campaign.duration_days), minAge: Number(campaign.min_age), maxAge: Number(campaign.max_age), countries: campaign.countries ?? [], objective: effectiveObjective });
    const { data: updated, error: updateError } = await supabase.from("ad_campaigns").update({ status: "review", pinterest_ad_account_id: account.id, effective_objective: effectiveObjective, external_campaign_id: external.campaignId, external_adset_id: external.adGroupId, external_creative_id: external.pinId, external_ad_id: external.adId, external_error: null }).eq("id", campaign.id).eq("user_id", userId).select("id,status,external_campaign_id,external_adset_id,external_creative_id,external_ad_id,effective_objective").single();
    if (updateError) return NextResponse.json({ error: "Campagne Pinterest créée mais statut Vendeo non enregistré" }, { status: 502 });
    return NextResponse.json({ campaign: updated, effective_objective: effectiveObjective, objective_fallback: trafficConfirmed });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Pinterest campaign creation failed";
    await supabase.from("ad_campaigns").update({ external_error: message }).eq("id", campaign.id).eq("user_id", userId);
    if (askedSales && !trafficConfirmed && isPinterestConversionTagError(message)) {
      return NextResponse.json({ error: pinterestTagShortMessage("fr"), code: PINTEREST_TAG_REQUIRED_CODE, fallback_available: true }, { status: 409 });
    }
    return NextResponse.json({ error: `Pinterest n’a pas accepté la campagne : ${message}. Réessaie.` }, { status: 502 });
  }
}
async function launchMeta(supabase: any, userId: string, campaign: any, body: any) {
  const accountId = typeof body?.meta_ad_account_id === "string" ? body.meta_ad_account_id : campaign.meta_ad_account_id;
  // Repli sur la page enregistree a la creation du brouillon : necessaire pour
  // reprendre une campagne depuis "Mes campagnes" (onglet ferme avant la fin,
  // cf. ResumeCampaignModal) sans repasser par le wizard pour la resélectionner.
  const pageId = typeof body?.page_id === "string" ? body.page_id : campaign.meta_page_id ?? null;
  if (!accountId) return NextResponse.json({ error: "Sélectionne un compte Meta Ads" }, { status: 400 });
  const { data: account, error: accountError } = await supabase.from("meta_ad_accounts").select("id,meta_account_id,access_token_encrypted,is_active,account_status").eq("id", accountId).eq("user_id", userId).maybeSingle();
  if (accountError) return NextResponse.json({ error: "Impossible de vérifier le compte Meta" }, { status: 500 });
  if (!account?.is_active) return NextResponse.json({ error: "Le compte Meta sélectionné n’est plus actif" }, { status: 400 });
  if (Number(campaign.min_age) < MIN_META_AD_AGE) {
    return NextResponse.json({ error: MIN_AGE_ERROR_FR, code: "META_MIN_AGE" }, { status: 400 });
  }
  const accessToken = decryptSecret(account.access_token_encrypted);
  // Choix du pixel pour l'objectif Ventes : on prend d'abord celui marqué
  // "configuré sur Chariow", sinon le pixel le plus récemment actif du compte pub
  // (même s'il n'a pas été coché à la main). Sans pixel, la route bloque avant
  // tout appel fournisseur et demande une confirmation séparée pour l’objectif Trafic.
  const { data: accountPixels } = await supabase
    .from("meta_pixels")
    .select("pixel_id,configured_on_chariow,last_fired_at")
    .eq("user_id", userId)
    .eq("ad_account_id", account.id)
    .order("configured_on_chariow", { ascending: false })
    .order("last_fired_at", { ascending: false, nullsFirst: false })
    .limit(1);
  // Pixel choisi explicitement par l'utilisateur au lancement : accepté seulement s'il
  // appartient bien à ce compte publicitaire (sinon on retombe sur le choix automatique).
  const requestedPixelId = typeof body?.meta_pixel_id === "string" && body.meta_pixel_id ? body.meta_pixel_id : null;
  let chosenPixel: { pixel_id: string } | null = null;
  if (requestedPixelId) {
    const { data: chosen } = await supabase
      .from("meta_pixels")
      .select("pixel_id")
      .eq("user_id", userId)
      .eq("ad_account_id", account.id)
      .eq("pixel_id", requestedPixelId)
      .maybeSingle();
    chosenPixel = chosen && typeof chosen.pixel_id === "string" ? chosen : null;
  }
  const pixelId = chosenPixel ? chosenPixel.pixel_id : typeof accountPixels?.[0]?.pixel_id === "string" ? accountPixels[0].pixel_id : null;
  const pixelAutoSelected = !chosenPixel && Boolean(pixelId) && accountPixels?.[0]?.configured_on_chariow !== true;
  const trafficFallbackConfirmed = campaign.objective === "sales" && !pixelId && body?.confirm_traffic_fallback === true;
  if (campaign.objective === "sales" && !pixelId && !trafficFallbackConfirmed) {
    return NextResponse.json({
      error: "Aucun pixel Meta n’a été trouvé. La campagne n’a pas été lancée. Confirme explicitement si tu veux la lancer avec l’objectif Trafic.",
      code: META_PIXEL_REQUIRED_CODE,
      fallback_available: true,
    }, { status: 409 });
  }
  const effectiveObjective = trafficFallbackConfirmed ? "traffic" : campaign.objective;
  const durationDays = Number(campaign.duration_days);
  // Début programmé (encore dans le futur) et fin : aucune en diffusion continue, sinon début + durée.
  const startTime = scheduledStartForMeta(campaign.start_at);
  const endTime = metaEndTime({ startAt: campaign.start_at, durationDays, continuous: campaign.is_continuous === true });
  // Réglages Advantage+ du wizard. Campagne sans valeur enregistrée (antérieure au réglage) :
  // créative activée, audience désactivée.
  const advantageCreative = campaign.advantage_creative !== false;
  const advantageAudience = campaign.advantage_audience === true;
  const effectiveMaxAge = advantageAudience ? 65 : Number(campaign.max_age);
  // Vidéo : pas de fonctions Advantage+ créative (retouches d'image, superpositions), et l'annonce
  // est créée directement ACTIVE (voir plus bas).
  const isVideo = isVideoMediaUrl(campaign.media_url);

  // Cas "rejected" : la publicité a été refusée par Meta après revue (voir
  // mapMetaEffectiveStatus / DISAPPROVED-WITH_ISSUES). On ne peut pas repasser
  // un objet désapprouvé en ACTIVE sans changer son contenu — Meta ne relance
  // une revue que si la création (texte/visuel/lien) change. On crée donc une
  // nouvelle créative avec les valeurs actuelles de la campagne (corrigées ou
  // non via "Modifier" avant de cliquer sur "Relancer"), on la rattache à
  // l'annonce existante (updateMetaAdCreative), puis on réactive
  // campagne/ad set/annonce : c'est ce changement de créative qui soumet la
  // publicité à une nouvelle revue Meta.
  if (campaign.status === "rejected" && campaign.external_campaign_id && campaign.external_adset_id && campaign.external_ad_id) {
    if (!pageId) return NextResponse.json({ error: "Sélectionne une page Facebook avant de relancer la campagne" }, { status: 400 });
    try {
      const campaignName = campaign.title || campaign.product_name || "Campagne Vendeo";
      const creative = await createCampaignCreative({ userId, accountId: `act_${account.meta_account_id}`, accessToken, name: `${campaignName} - Creative (relance)`, pageId, link: withVendeoCampaignTracking(campaign.destination_url, campaign.id), headline: campaignName, advantageCreative, campaign });
      await updateMetaAdCreative({ adId: campaign.external_ad_id, accessToken, creativeId: String(creative.id) });
      await activateMetaCampaign({ campaignId: campaign.external_campaign_id, adSetId: campaign.external_adset_id, adId: campaign.external_ad_id, accessToken });
      const { data: updated, error: updateError } = await supabase.from("ad_campaigns").update({ status: "review", meta_ad_account_id: account.id, external_creative_id: String(creative.id), external_error: null, autopilot_paused_at: null, autopilot_pause_reason: null, destination_url: withVendeoCampaignTracking(campaign.destination_url, campaign.id) }).eq("id", campaign.id).eq("user_id", userId).select("id,status,external_campaign_id,external_adset_id,external_creative_id,external_ad_id,effective_objective").single();
      if (updateError) return NextResponse.json({ error: "Campagne relancée chez Meta mais statut Vendeo non enregistré" }, { status: 502 });
      await supabase.from("meta_campaigns").update({ status: "ACTIVE" }).eq("meta_campaign_id", campaign.external_campaign_id);
      return NextResponse.json({ campaign: updated });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : "Relance Meta échouée";
      await supabase.from("ad_campaigns").update({ external_error: message }).eq("id", campaign.id).eq("user_id", userId);
      return NextResponse.json({ error: `Meta n’a pas accepté la relance : ${message}. Corrige le contenu puis réessaie.` }, { status: 502 });
    }
  }

  // Cas de reprise : la campagne existe déjà chez Meta en PAUSED (essai
  // précédent) — on l'active simplement au lieu d'en recréer une deuxième.
  if (campaign.external_campaign_id && campaign.external_adset_id && campaign.external_ad_id) {
    try {
      await activateMetaCampaign({ campaignId: campaign.external_campaign_id, adSetId: campaign.external_adset_id, adId: campaign.external_ad_id, accessToken });
      const { data: updated, error: updateError } = await supabase.from("ad_campaigns").update({ status: "review", external_error: null, autopilot_paused_at: null, autopilot_pause_reason: null }).eq("id", campaign.id).eq("user_id", userId).select("id,status,external_campaign_id,external_adset_id,external_creative_id,external_ad_id,effective_objective").single();
      if (updateError) return NextResponse.json({ error: "Campagne activée chez Meta mais statut Vendeo non enregistré" }, { status: 502 });
      await supabase.from("meta_campaigns").update({ status: "ACTIVE" }).eq("meta_campaign_id", campaign.external_campaign_id);
      return NextResponse.json({ campaign: updated });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : "Activation Meta échouée";
      await supabase.from("ad_campaigns").update({ external_error: message }).eq("id", campaign.id).eq("user_id", userId);
      return NextResponse.json({ error: `Meta n’a pas accepté l’activation : ${message}. Réessaie.` }, { status: 502 });
    }
  }

  if (!pageId) return NextResponse.json({ error: "Sélectionne une page Facebook avant de lancer la campagne" }, { status: 400 });

  try {
    const funding = await getMetaAccountFunding(`act_${account.meta_account_id}`, accessToken);
    const issue = describeMetaFundingIssue(funding);
    if (issue) return NextResponse.json({ error: issue.message, code: issue.code, account_quality_url: "https://www.facebook.com/accountquality", billing_url: "https://business.facebook.com/billing_hub" }, { status: 400 });
  } catch (fundingError) {
    // Si Meta est momentanément indisponible pour cette vérification, on ne bloque pas
    // le lancement pour autant — Meta refusera de toute façon la création si besoin.
  }

  await supabase.from("ad_campaigns").update({ meta_ad_account_id: account.id, max_age: effectiveMaxAge, external_error: null }).eq("id", campaign.id).eq("user_id", userId);
  // Campagne créée chez Meta pendant CE lancement mais pas encore rattachée à la ligne Vendeo :
  // si l'ad set / la créative / l'annonce est refusé ensuite, on la supprime pour ne pas laisser
  // une campagne vide et active dans le gestionnaire de pub de l'utilisateur.
  let createdMetaCampaignId: string | null = null;
  let launchStep = "prepare";
  let launchPersisted = false;
  try {
    const campaignName = campaign.title || campaign.product_name || "Campagne Vendeo";
    // Vidéo : envoyée à Meta et traitée AVANT de créer la campagne, pour ne pas laisser de
    // campagne orpheline chez Meta si la vidéo est refusée ou trop longue à traiter.
    launchStep = isVideo ? "prepare_video" : "prepare_creative";
    const preparedVideo = isVideo ? await prepareMetaCreativeVideo({ accountId: `act_${account.meta_account_id}`, accessToken, videoUrl: campaign.media_url, name: campaignName }) : null;
    // On crée directement en ACTIVE : le clic sur "Lancer la campagne" soumet
    // immédiatement la campagne à la modération Meta.
    launchStep = "create_campaign";
    const external = await createMetaCampaign({ accountId: `act_${account.meta_account_id}`, accessToken, name: campaignName, objective: effectiveObjective, dailyBudget: Number(campaign.daily_budget), status: "ACTIVE" });
    createdMetaCampaignId = external.id;
    launchStep = "create_ad_set";
    const adSet = await createMetaAdSet({
      accountId: `act_${account.meta_account_id}`,
      accessToken,
      campaignId: external.id,
      name: `${campaignName} - Audience`,
      dailyBudget: Number(campaign.daily_budget),
      countries: campaign.countries?.length ? campaign.countries : ["BJ"],
      // Ciblage précis (région/ville) choisi via le widget de recherche
      // d'audience — retombe sur `countries` (pays entiers) si absent.
      geoTargeting: campaign.geo_targeting ?? null,
      minAge: Number(campaign.min_age),
      maxAge: effectiveMaxAge,
      interests: campaign.meta_targeting?.interests ?? [],
      gender: campaign.meta_targeting?.gender ?? null,
      locales: Array.isArray(campaign.meta_targeting?.locales) ? campaign.meta_targeting.locales : [],
      objective: effectiveObjective,
      pixelId: effectiveObjective === "sales" ? pixelId : null,
      endTime,
      startTime,
      advantageAudience,
      status: "ACTIVE",
    });
    launchStep = "create_creative";
    const creative = await createCampaignCreative({ userId, accountId: `act_${account.meta_account_id}`, accessToken, name: `${campaignName} - Creative`, pageId, link: withVendeoCampaignTracking(campaign.destination_url, campaign.id), headline: campaignName, advantageCreative, campaign, preparedVideo });
    // Advantage+ créative activé : Meta impose le parcours création en PAUSED → aperçu des
    // fonctions → activation (publishMetaAdWithAdvantage). Désactivé (ou vidéo, sans fonction Advantage+) :
    // annonce créée ACTIVE directement.
    launchStep = advantageCreative && !isVideo ? "publish_ad_with_advantage" : "create_ad";
    const adInput = { accountId: `act_${account.meta_account_id}`, accessToken, name: `${campaignName} - Ad`, adsetId: String(adSet.id), creativeId: String(creative.id) };
    const ad = advantageCreative && !isVideo ? await publishMetaAdWithAdvantage(adInput) : await createMetaAd({ ...adInput, status: "ACTIVE" });
    const { data: updated, error: updateError } = await supabase.from("ad_campaigns").update({ status: "review", meta_ad_account_id: account.id, effective_objective: effectiveObjective, external_campaign_id: external.id, external_adset_id: String(adSet.id), external_creative_id: String(creative.id), external_ad_id: String(ad.id), external_error: null, destination_url: withVendeoCampaignTracking(campaign.destination_url, campaign.id) }).eq("id", campaign.id).eq("user_id", userId).select("id,status,external_campaign_id,external_adset_id,external_creative_id,external_ad_id,effective_objective").single();
    if (updateError) { launchPersisted = true; return NextResponse.json({ error: "Campagne Meta créée mais statut Vendeo non enregistré" }, { status: 502 }); }
    launchPersisted = true;
    await supabase.from("meta_campaigns").upsert({ ad_account_id: account.id, meta_campaign_id: external.id, name: campaign.title || "Campagne Vendeo", status: "ACTIVE", objective: external.objective }, { onConflict: "ad_account_id,meta_campaign_id" });
    return NextResponse.json({
      campaign: updated,
      effective_objective: effectiveObjective,
      objective_fallback: campaign.objective === "sales" && effectiveObjective === "traffic",
      // Pixel du compte pub utilisé automatiquement (non marqué "configuré sur Chariow") :
      // on prévient l'utilisateur de vérifier qu'il est bien installé dans sa boutique.
      pixel_auto_selected: effectiveObjective === "sales" && pixelAutoSelected,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Meta campaign creation failed";
    console.error("Meta campaign launch failed", {
      campaignId: campaign.id,
      metaAccountId: account.meta_account_id,
      step: launchStep,
      objective: effectiveObjective,
      message,
      createdMetaCampaignId,
    });
    if (createdMetaCampaignId && !launchPersisted) {
      try {
        await deleteMetaCampaign({ campaignId: createdMetaCampaignId, accessToken });
      } catch (cleanupError) {
        console.error("Meta orphan campaign cleanup failed", { campaignId: createdMetaCampaignId, message: cleanupError instanceof Error ? cleanupError.message : "unknown" });
      }
    }
    await supabase.from("ad_campaigns").update({ external_error: message }).eq("id", campaign.id).eq("user_id", userId);
    return NextResponse.json({ error: `Meta n’a pas accepté la campagne : ${message}. Réessaie.` }, { status: 502 });
  }
}
