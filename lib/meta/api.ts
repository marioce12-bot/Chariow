import type { MetaInsight } from "./types";
import { createMetaGraphError, fetchMetaGraph } from "./graph";

export const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v23.0";
export const META_GRAPH_BASE_URL = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

function graphUrl(path: string, params: Record<string, string>) {
  const url = new URL(`${META_GRAPH_BASE_URL}/${path}`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return url;
}

export async function fetchMetaAccounts(accessToken: string) {
  const response = await fetchMetaGraph(graphUrl("me/adaccounts", { fields: "id,name,currency,account_status", limit: "100", access_token: accessToken }), { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw createMetaGraphError(json?.error, response.status, `Meta accounts request failed (${response.status})`);
  return Array.isArray(json.data) ? json.data as Array<Record<string, unknown>> : [];
}

export async function fetchMetaAccountStatus(accountId: string, accessToken: string): Promise<number> {
  const response = await fetchMetaGraph(graphUrl(accountId, { fields: "account_status", access_token: accessToken }), { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw createMetaGraphError(json?.error, response.status, `Meta account status request failed (${response.status})`);
  const status = Number(json.account_status);
  if (!Number.isInteger(status) || status <= 0) throw new Error("Meta n’a pas renvoyé un account_status valide");
  return status;
}

/**
 * Récupère compte, pages et pixels en parallèle, mais SANS laisser l'échec
 * d'un seul de ces trois appels faire échouer les autres : on a vu en
 * production un cas ("API access blocked.") où l'appel sur le nœud du compte
 * (demandant le champ sensible "business") échouait alors que "me/accounts"
 * (les pages) répondait normalement — et bloquait donc à tort la sélection
 * de page dans le wizard alors que les pages étaient parfaitement accessibles.
 * On ne demande plus le champ "business" (non utilisé par l'appelant), et
 * chaque appel a maintenant son propre résultat/erreur.
 */
export async function fetchMetaResources(accountId: string, accessToken: string) {
  const account = graphUrl(accountId, { fields: "id,name,account_status,currency", access_token: accessToken });
  const pages = graphUrl("me/accounts", { fields: "id,name,access_token,instagram_business_account", limit: "100", access_token: accessToken });
  const pixels = graphUrl(`${accountId}/adspixels`, { fields: "id,name", limit: "100", access_token: accessToken });

  const [accountResult, pagesResult, pixelsResult] = await Promise.all([
    fetchMetaGraph(account, { cache: "no-store" }).then(async (r) => ({ ok: r.ok, json: await r.json().catch(() => ({})) })),
    fetchMetaGraph(pages, { cache: "no-store" }).then(async (r) => ({ ok: r.ok, json: await r.json().catch(() => ({})) })),
    fetchMetaGraph(pixels, { cache: "no-store" }).then(async (r) => ({ ok: r.ok, json: await r.json().catch(() => ({})) })),
  ]);

  const errorMessage = (result: { ok: boolean; json: Record<string, unknown> }) =>
    typeof (result.json as { error?: { message?: unknown } })?.error?.message === "string"
      ? String((result.json as { error?: { message?: string } }).error!.message)
      : null;

  return {
    account: accountResult.ok ? accountResult.json : {},
    accountError: accountResult.ok ? null : errorMessage(accountResult) ?? "Impossible de lire le compte Meta",
    pages: pagesResult.ok && Array.isArray((pagesResult.json as { data?: unknown }).data) ? (pagesResult.json as { data: unknown[] }).data : [],
    pagesError: pagesResult.ok ? null : errorMessage(pagesResult) ?? "Impossible de lire les pages Facebook",
    pixels: pixelsResult.ok && Array.isArray((pixelsResult.json as { data?: unknown }).data) ? (pixelsResult.json as { data: unknown[] }).data : [],
  };
}

export async function fetchMetaPageAccessToken(pageId: string, accessToken: string) {
  const response = await fetchMetaGraph(graphUrl(pageId, { fields: "id,access_token", access_token: accessToken }), { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || typeof json.access_token !== "string") throw createMetaGraphError(json?.error, response.status, "Impossible d’accéder à la page Facebook sélectionnée");
  return json.access_token;
}

export class MetaCampaignIdentityUnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MetaCampaignIdentityUnsupportedError";
  }
}

export async function fetchMetaInsights(
  accountId: string,
  accessToken: string,
  from: string,
  to: string,
  level: "campaign" | "adset" | "ad",
  options: { includeCampaignIdentity?: boolean } = {},
) {
  const identityFields = level === "campaign"
    ? options.includeCampaignIdentity === false ? [] : ["campaign_id", "campaign_name"]
    : level === "adset"
      ? ["adset_id", "adset_name"]
      : ["ad_id", "ad_name"];
  const fields = [...identityFields, "impressions", "reach", "clicks", "spend", "ctr", "cpc", "cpm", "actions", "action_values", "purchase_roas"].join(",");
  const url = graphUrl(`${accountId}/insights`, { fields, level, time_range: JSON.stringify({ since: from, until: to }), time_increment: "1", limit: "500", access_token: accessToken });
  const rows: MetaInsight[] = [];
  let next: string | null = url.toString();
  while (next) {
    let response: Response | null = null;
    let json: Record<string, any> = {};
    for (let attempt = 0; attempt < 4; attempt += 1) {
      response = await fetchMetaGraph(next, { cache: "no-store" });
      json = await response.json().catch(() => ({}));
      const error = json?.error as Record<string, unknown> | undefined;
      const code = Number(error?.code);
      const throttled = response.status === 429 || [4, 17, 32, 613].includes(code) || error?.is_transient === true;
      if (response.ok || !throttled || attempt === 3) break;
      const retryAfter = Number(response.headers.get("retry-after"));
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(30_000, retryAfter * 1000)
        : Math.min(8_000, 1_000 * (2 ** attempt));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    if (!response?.ok) {
      const graphError = json?.error as Record<string, unknown> | undefined;
      if (level === "campaign" && options.includeCampaignIdentity !== false && Number(graphError?.code) === 100) {
        throw new MetaCampaignIdentityUnsupportedError(typeof graphError?.message === "string" ? graphError.message : "Meta refuse les champs campaign_id/campaign_name");
      }
      throw createMetaGraphError(graphError, response?.status ?? 500, `Meta insights request failed (${response?.status ?? 500})`);
    }
    if (Array.isArray(json.data)) rows.push(...json.data as MetaInsight[]);
    next = typeof json?.paging?.next === "string" ? json.paging.next : null;
  }
  return rows;
}

export function actionValue(actions: unknown, types: string[]) {
  if (!Array.isArray(actions)) return 0;
  for (const type of types) {
    const action = actions.find((item) => item && typeof item === "object" && String((item as { action_type?: unknown }).action_type) === type) as { value?: unknown } | undefined;
    if (!action) continue;
    const value = Number(action.value ?? 0);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return 0;
}

export async function getMetaAccountFunding(accountId: string, accessToken: string) {
  const response = await fetchMetaGraph(graphUrl(accountId, { fields: "account_status,disable_reason,balance,amount_spent,spend_cap,currency,is_prepay_account,funding_source_details", access_token: accessToken }), { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw createMetaGraphError(json?.error, response.status, "Impossible de vérifier le compte Meta");
  return {
    accountStatus: Number(json.account_status ?? 0),
    hasFundingSource: json.funding_source_details != null,
    balance: json.balance != null ? Number(json.balance) : null,
    currency: typeof json.currency === "string" ? json.currency : null,
    isPrepayAccount: Boolean(json.is_prepay_account),
  };
}

/**
 * Distingue les cas bloquants avant de lancer une campagne.
 * Retourne null si rien ne bloque, sinon un message clair pour le tableau de bord.
 * Volontairement prudent sur `balance`/`spend_cap` : leur sens exact diffère selon
 * que le compte est prépayé ou facturé après coup (postpay). On ne bloque donc que sur
 * les deux signaux fiables à 100% : compte non actif, et aucun moyen de paiement du tout.
 */
// Raison lisible pour chaque état account_status documenté par Meta.
const META_ACCOUNT_STATUS_REASON: Record<number, string> = {
  1: "actif",
  2: "compte désactivé",
  3: "solde impayé",
  7: "en revue de risque",
  8: "en attente de règlement",
  9: "en période de grâce",
  100: "en cours de fermeture",
  101: "compte fermé",
  201: "au moins un compte actif",
  202: "tous les comptes fermés",
};

export function describeMetaAccountStatus(status: number): string {
  return META_ACCOUNT_STATUS_REASON[status] ?? `état inconnu (code ${status})`;
}

// Les statuts compte agrégés 201/202 sont également documentés par Meta.
// 8/9 et 201 ne suffisent pas à conclure à une panne : on se fie au statut effectif.
export function isMetaAccountStatusBlocking(status: number | null | undefined): boolean {
  return typeof status === "number" && [2, 3, 7, 100, 101, 202].includes(status);
}

export function describeMetaFundingIssue(funding: { accountStatus: number; hasFundingSource: boolean }): { code: string; message: string } | null {
  if (![1, 8, 9, 201].includes(funding.accountStatus)) {
    const reason = describeMetaAccountStatus(funding.accountStatus);
    return { code: "META_ACCOUNT_RESTRICTED", message: `Ce compte publicitaire Meta n'est pas actif (${reason}). Vérifie son état dans Meta Account Quality avant de relancer.` };
  }
  if (!funding.hasFundingSource) {
    return { code: "META_NO_PAYMENT_METHOD", message: "Aucun moyen de paiement n'est configuré sur ce compte Meta Ads. Ajoute une carte dans Meta Business Manager (Facturation) avant de lancer une campagne." };
  }
  return null;
}

export interface MetaGeoSuggestion {
  key: string;
  name: string;
  type: "country" | "region" | "city";
  countryCode: string;
}

/**
 * Widget de recherche d'audience (étape 3 du wizard "Lancer une pub") : renvoie
 * les régions/villes correspondant à la recherche via l'endpoint de recherche
 * de lieux de Meta (type=adgeolocation). Les pays sont gérés localement
 * (lib/geo/countries.ts) — on ne demande donc à Meta que region/city ici, pour
 * ne pas dupliquer les pays déjà couverts côté client.
 */
export async function searchMetaGeoLocations(query: string, accessToken: string): Promise<MetaGeoSuggestion[]> {
  const url = graphUrl("search", {
    type: "adgeolocation",
    q: query,
    location_types: JSON.stringify(["region", "city"]),
    limit: "10",
    access_token: accessToken,
  });
  const response = await fetchMetaGraph(url, { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw createMetaGraphError(json?.error, response.status, "Recherche de lieu Meta indisponible");
  const rows = Array.isArray(json.data) ? json.data as Array<Record<string, unknown>> : [];
  return rows
    .map((row) => {
      const type = row.type === "region" ? "region" as const : "city" as const;
      const countryCode = typeof row.country_code === "string" ? row.country_code.toUpperCase() : "";
      const region = typeof row.region === "string" ? row.region : null;
      const countryName = typeof row.country_name === "string" ? row.country_name : null;
      const name = typeof row.name === "string" ? row.name : "";
      // Meta ne renvoie pas toujours le pays/la région dans le libellé lui-même
      // (ex: "Paris" tout court) — on les ajoute pour lever toute ambiguïté
      // dans la liste de suggestions (il existe plusieurs "Paris" dans le monde).
      const suffix = [type === "city" ? region : null, countryName].filter(Boolean).join(", ");
      return {
        key: String(row.key ?? ""),
        name: suffix ? `${name}, ${suffix}` : name,
        type,
        countryCode,
      };
    })
    .filter((row) => row.key && row.name && row.countryCode);
}


export interface MetaInterestSuggestion {
  id: string;
  name: string;
  audienceSize?: number;
}

/** Recherche des intérêts disponibles dans l’outil de ciblage détaillé Meta. */
export async function searchMetaInterests(query: string, accessToken: string, options: { locale?: string } = {}): Promise<MetaInterestSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const response = await fetchMetaGraph(graphUrl("search", {
    type: "adinterest",
    q: trimmed.slice(0, 100),
    limit: "15",
    ...(options.locale ? { locale: options.locale } : {}),
    access_token: accessToken,
  }), { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw createMetaGraphError(json?.error, response.status, "Recherche de centres d’intérêt Meta indisponible");
  const rows = Array.isArray(json.data) ? json.data as Array<Record<string, unknown>> : [];
  return rows.flatMap((row): MetaInterestSuggestion[] => {
    const id = typeof row.id === "string" ? row.id : "";
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!/^\d{1,30}$/.test(id) || !name) return [];
    const audienceSize = Number(row.audience_size);
    return [{ id, name, ...(Number.isFinite(audienceSize) && audienceSize > 0 ? { audienceSize } : {}) }];
  });
}


export interface MetaLocaleSuggestion {
  key: number;
  name: string;
}

/** Recherche des langues disponibles dans l’outil de ciblage Meta (type=adlocale). */
export async function searchMetaLocales(query: string, accessToken: string): Promise<MetaLocaleSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const response = await fetchMetaGraph(graphUrl("search", {
    type: "adlocale",
    q: trimmed.slice(0, 60),
    limit: "15",
    access_token: accessToken,
  }), { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw createMetaGraphError(json?.error, response.status, "Recherche de langues Meta indisponible");
  const rows = Array.isArray(json.data) ? json.data as Array<Record<string, unknown>> : [];
  return rows.flatMap((row): MetaLocaleSuggestion[] => {
    const key = Number(row.key);
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!Number.isInteger(key) || key <= 0 || !name) return [];
    return [{ key, name }];
  });
}
