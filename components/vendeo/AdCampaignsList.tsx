"use client";

import "./ad-campaigns-list.css";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CopyPlus, Info, Loader2, PauseCircle, PlayCircle, RefreshCw, Trash2, X } from "lucide-react";
import { ResumeCampaignModal } from "./wizard/ResumeCampaignModal";
import { LaunchAdWizard } from "./wizard/LaunchAdWizard";
import { VariantPackWizard } from "./AdVariantPackWizard";
import type { Platform } from "./wizard/types";
import { SkeletonRows } from "@/components/dashboard/Skeleton";
import { useI18n } from "@/lib/i18n/i18n";
import { campaignErrorMessage } from "@/lib/i18n/campaign-errors";
import type { PlanId } from "@/lib/plans";
import { getMetaCampaignLifecycle, getMetaPausedReason, isMetaPausedReason, isPlainMetaPause } from "@/lib/meta/status";
import { useNavigationCache, useNavigationData } from "@/components/dashboard/NavigationDataCache";
import { CampaignMedia } from "./CampaignMedia";
import { formatGeoTargetingSummary } from "@/lib/ad-campaigns/geo";
import { formatAdMoney } from "./types";
import type { CampaignPerformance } from "@/lib/ad-campaigns/performance";

type AdCampaign = {
  id: string;
  product_id: string;
  platform: Platform;
  status: string;
  objective: string;
  effective_objective?: string | null;
  title: string | null;
  daily_budget: number;
  duration_days: number;
  start_at?: string | null;
  is_continuous?: boolean | null;
  estimated_budget: number;
  external_error: string | null;
  created_at: string;
  product_name?: string | null;
  ad_text?: string | null;
  destination_url?: string | null;
  external_campaign_id?: string | null;
  external_adset_id?: string | null;
  external_ad_id?: string | null;
  countries?: string[] | null;
  geo_targeting?: { countries?: string[]; country_groups?: string[]; regions?: { key: string; name: string }[]; cities?: { key: string; name: string }[] } | null;
  meta_page_id?: string | null;
  call_to_action?: string | null;
  advantage_creative?: boolean | null;
  advantage_audience?: boolean | null;
  meta_ad_account_id?: string | null;
  tiktok_ad_account_id?: string | null;
  pinterest_ad_account_id?: string | null;
  ad_set_name?: string | null;
  ad_name?: string | null;
  min_age?: number | null;
  max_age?: number | null;
  media_url?: string | null;
  carousel_urls?: string[] | null;
  performance?: CampaignPerformance;
  autopilot_enabled?: boolean | null;
  autopilot_paused_at?: string | null;
  autopilot_pause_reason?: string | null;
};

type AdVariantPackSummary = {
  id: string;
  product_name: string;
  status: string;
  external_campaign_id?: string | null;
  daily_budget?: number | string | null;
  duration_days?: number | null;
  created_at: string;
  checkpoints?: {
    activated?: boolean | null;
    campaignId?: string | null;
    adsets?: Array<string | null>;
    ads?: Array<string | null>;
    meta_state?: { status?: string; synced_at?: string; sync_error?: string; ads?: { id: string; status: string }[] } | null;
  } | null;
  variants?: { id: string; angle: string; format: string; media?: string[] }[] | null;
};

type PackAction = "pause" | "activate" | "delete" | "pause-ad" | "activate-ad";
type MetaActionPreview = { name?: string; platform?: string; action?: string; currentStatus?: string; warning?: string };
type PendingMetaConfirmation =
  | { kind: "campaign"; campaignId: string; campaignName: string; action: "pause" | "activate"; token: string; preview: MetaActionPreview }
  | { kind: "pack"; packId: string; packName: string; action: PackAction; adIndex?: number; token: string; preview: MetaActionPreview };

function parseMetaActionWarning(warning: string | undefined) {
  const match = warning?.match(/^Cible Meta : campagne ([^,]+), ensemble ([^,]+), publicité ([^.]+)\. Statut demandé sur les trois : ([^.]+)\. (.+?) Les règles automatiques de budget associées seront désactivées\.$/);
  if (!match) return null;
  return {
    targets: [
      { label: "Campagne", value: match[1] },
      { label: "Ensemble", value: match[2] },
      { label: "Publicité", value: match[3] },
    ],
    requestedStatus: match[4],
    budget: match[5],
  };
}

function getMetaControlAction(campaign: AdCampaign): "pause" | "activate" | null {
  if (campaign.platform !== "meta" || !campaign.external_campaign_id || !campaign.external_adset_id || !campaign.external_ad_id) return null;
  if (getMetaCampaignLifecycle(campaign.status, campaign.external_error)) return null;
  if (["paused", "autopilot_paused"].includes(campaign.status)) return "activate";
  if (["active", "review", "preparing", "unknown"].includes(campaign.status)) return "pause";
  return null;
}

function getVariantPackStatus(pack: AdVariantPackSummary, en: boolean, statusLabels: Record<string, string>): string {
  if (pack.status === "completed" && pack.checkpoints?.activated === true) {
    const metaStatus = pack.checkpoints?.meta_state?.status;
    if (metaStatus) return statusLabels[metaStatus] ?? STATUS_META[metaStatus]?.label ?? (en ? "Status unknown" : "Statut inconnu");
    return en ? "Syncing Meta status…" : "Synchronisation du statut Meta…";
  }
  if (pack.status === "blocked") return en ? "Checks blocked" : "Vérifications bloquées";
  if (pack.status === "claimed" || pack.status === "ambiguous") return en ? "Needs verification" : "À vérifier";
  return en ? "Launch status unavailable" : "Statut de lancement indisponible";
}

const STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  draft: { label: "Brouillon", bg: "#F3F4F6", fg: "#374151" },
  account_required: { label: "Compte requis", bg: "#FEF3C7", fg: "#92400E" },
  submitting: { label: "Création en cours…", bg: "#DBEAFE", fg: "#1E40AF" },
  paused: { label: "Suspendue", bg: "#E0E7FF", fg: "#3730A3" },
  meta_paused: { label: "En pause chez Meta", bg: "#FEF3C7", fg: "#92400E" },
  autopilot_paused: { label: "En pause", bg: "#FEF3C7", fg: "#92400E" },
  paid: { label: "Prête à lancer", bg: "#E0E7FF", fg: "#3730A3" },
  review: { label: "En cours d'examen", bg: "#FEF3C7", fg: "#92400E" },
  preparing: { label: "Préparation en cours", bg: "#DBEAFE", fg: "#1E40AF" },
  unknown: { label: "Statut à vérifier", bg: "#FEF3C7", fg: "#92400E" },
  active: { label: "Active", bg: "#D1FAE5", fg: "#065F46" },
  meta_active: { label: "Active chez Meta", bg: "#D1FAE5", fg: "#065F46" },
  rejected: { label: "Rejetée", bg: "#FEE2E2", fg: "#991B1B" },
  error: { label: "Erreur", bg: "#FEE2E2", fg: "#991B1B" },
  completed: { label: "Terminée", bg: "#F3F4F6", fg: "#374151" },
  archived: { label: "Archivée", bg: "#F3F4F6", fg: "#374151" },
  deleted: { label: "Supprimée chez Meta", bg: "#F3F4F6", fg: "#374151" },
  unavailable: { label: "Statut à vérifier", bg: "#FEF3C7", fg: "#92400E" },
};

/**
 * Liste "Mes campagnes publicitaires" — affichée sur la Vue d'ensemble juste
 * après la carte d'activité. Sans elle, une campagne créée via le wizard
 * disparaît de la vue (le wizard se ferme, la seule trace visible dans l'UI
 * était le tableau de performances, alimenté uniquement par la synchro Meta
 * du lendemain). Chaque campagne créée apparaît ici immédiatement avec son
 * statut, et un bouton permet de relancer une campagne sans repasser par le wizard.
 *
 */
export function AdCampaignsList({ storeId, plan: planProp, onNewCampaign, includeVariantPacks = false }: { storeId: string | null; plan?: PlanId; onNewCampaign: () => void; includeVariantPacks?: boolean }) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const statusLabels: Record<string, string> = Object.fromEntries(Object.keys(STATUS_META).map((key) => [key, t(`adsExtra.status.${key}`)]));
  // Le plan sert au wizard de modification (ex. placement WhatsApp) : repris de la
  // prop si le parent le fournit, sinon lu une fois depuis /api/subscription.
  const [fetchedPlan, setFetchedPlan] = useState<PlanId>("starter");
  const plan = planProp ?? fetchedPlan;
  useEffect(() => {
    if (planProp) return;
    let cancelled = false;
    fetch("/api/subscription").then((r) => (r.ok ? r.json() : null)).then((data) => {
      if (!cancelled && data?.subscription?.plan) setFetchedPlan(data.subscription.plan as PlanId);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [planProp]);
  // Scope the shared in-memory key by storeId. The API already authorizes and
  // filters this optional parameter, so the overview and this list deduplicate.
  const campaignsUrl = storeId ? `/api/ad-campaigns?store_id=${encodeURIComponent(storeId)}` : null;
  const campaignsQuery = useNavigationData<{ campaigns?: AdCampaign[] }>(campaignsUrl, { freshMs: 5 * 60_000, refreshIntervalMs: 5 * 60_000, visibleOnly: true });
  const variantPacksUrl = includeVariantPacks && storeId ? `/api/ad-variant-packs?store_id=${encodeURIComponent(storeId)}` : null;
  const variantPacksQuery = useNavigationData<{ packs?: AdVariantPackSummary[] }>(variantPacksUrl, { freshMs: 5 * 60_000, refreshIntervalMs: 5 * 60_000, visibleOnly: true });
  const navigationCache = useNavigationCache();
  const campaigns = Array.isArray(campaignsQuery.data?.campaigns) ? campaignsQuery.data.campaigns : [];
  const currentCampaigns = campaigns
    .filter((campaign) => !["archived", "deleted"].includes(getMetaCampaignLifecycle(campaign.status, campaign.external_error) ?? ""))
    .sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || b.created_at.localeCompare(a.created_at));
  const currentVariantPacks = (Array.isArray(variantPacksQuery.data?.packs) ? variantPacksQuery.data.packs : [])
    .filter((pack) => pack.status !== "draft" && !["archived", "deleted"].includes(pack.checkpoints?.meta_state?.status ?? ""))
    .sort((a, b) => Number(b.checkpoints?.meta_state?.status === "active") - Number(a.checkpoints?.meta_state?.status === "active") || b.created_at.localeCompare(a.created_at));
  const loading = campaignsQuery.loading;
  const [resuming, setResuming] = useState<AdCampaign | null>(null);
  const [correcting, setCorrecting] = useState<AdCampaign | null>(null);
  // Duplication : wizard pré-rempli avec cette campagne, qui crée un nouveau brouillon.
  const [duplicating, setDuplicating] = useState<AdCampaign | null>(null);
  const [correctionFromDetail, setCorrectionFromDetail] = useState(false);
  const [selected, setSelected] = useState<AdCampaign | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [metaActionBusy, setMetaActionBusy] = useState<string | null>(null);
  const [metaActionError, setMetaActionError] = useState<string | null>(null);
  const [packActionBusy, setPackActionBusy] = useState<string | null>(null);
  const [packActionError, setPackActionError] = useState<string | null>(null);
  const [pendingMetaConfirmation, setPendingMetaConfirmation] = useState<PendingMetaConfirmation | null>(null);
  const metaActionConfirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const metaActionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [duplicatingPack, setDuplicatingPack] = useState<Record<string, any> | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const refreshInFlight = useRef(false);
  const refreshRequested = useRef(false);
  const latestRefresh = useRef<(() => Promise<void>) | null>(null);
  const lastAutoRefreshAt = useRef(0);
  const lastAutoRefreshKey = useRef("");
  const detailHistoryEntry = useRef(false);
  const openDetail = useCallback((campaign: AdCampaign) => {
    setMetaActionError(null);
    setDeleteError(null);
    if (!detailHistoryEntry.current) {
      const currentHistoryState = window.history.state;
      window.history.pushState({ ...(currentHistoryState ?? {}), __vendeoCampaignDetail: true }, "");
      detailHistoryEntry.current = true;
    }
    setSelected(campaign);
  }, []);
  const closeDetail = useCallback(() => {
    setSelected(null);
    if (detailHistoryEntry.current) {
      detailHistoryEntry.current = false;
      window.history.back();
    }
  }, []);
  useEffect(() => {
    if (!selected) return;
    const body = document.body;
    const root = document.documentElement;
    const previousBodyOverflow = body.style.overflow;
    const previousRootOverflow = root.style.overflow;
    const previousOverscrollBehavior = body.style.overscrollBehavior;

    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
    root.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (pendingMetaConfirmation) {
          setPendingMetaConfirmation(null);
          return;
        }
        closeDetail();
      }
    };
    const onPopState = () => {
      detailHistoryEntry.current = false;
      setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
      body.style.overflow = previousBodyOverflow;
      body.style.overscrollBehavior = previousOverscrollBehavior;
      root.style.overflow = previousRootOverflow;
    };
  }, [selected?.id, closeDetail, pendingMetaConfirmation]);
  useEffect(() => {
    if (pendingMetaConfirmation) {
      metaActionConfirmButtonRef.current?.focus();
      return;
    }
    if (metaActionBusy === null && packActionBusy === null && metaActionTriggerRef.current?.isConnected) {
      metaActionTriggerRef.current.focus();
      metaActionTriggerRef.current = null;
    }
  }, [pendingMetaConfirmation, metaActionBusy, packActionBusy]);
  useEffect(() => () => {
    if (detailHistoryEntry.current) {
      detailHistoryEntry.current = false;
      window.history.back();
    }
  }, []);
  useEffect(() => {
    if (!selected) return;
    const latest = campaigns.find((campaign) => campaign.id === selected.id);
    if (latest && !editing && JSON.stringify(latest) !== JSON.stringify(selected)) {
      setSelected((current) => current?.id === selected.id ? { ...current, ...latest } : current);
    } else if (latest && editing && (latest.status !== selected.status || latest.external_error !== selected.external_error)) {
      setSelected((current) => current?.id === selected.id ? { ...current, status: latest.status, external_error: latest.external_error } : current);
    }
  }, [campaigns, selected, editing]);
  const load = useCallback(async () => {
    await Promise.all([
      ...(campaignsUrl ? [navigationCache.load(campaignsUrl, 0, true)] : []),
      ...(variantPacksUrl ? [navigationCache.load(variantPacksUrl, 0, true)] : []),
    ]);
  }, [campaignsUrl, navigationCache, variantPacksUrl]);
  const runMetaAction = useCallback(async (campaign: AdCampaign, action: "pause" | "activate") => {
    if (metaActionBusy) return;
    setMetaActionBusy(campaign.id);
    setMetaActionError(null);
    try {
      const preparedResponse = await fetch("/api/chat/campaign-actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phase: "prepare", action, campaignId: campaign.id }),
      });
      const prepared = await preparedResponse.json().catch(() => null) as { error?: string; token?: string; preview?: MetaActionPreview } | null;
      if (!preparedResponse.ok || !prepared?.token || !prepared.preview) {
        setMetaActionError(prepared?.error ?? (locale === "en" ? "Could not verify this campaign with Meta." : "Impossible de vérifier cette campagne auprès de Meta."));
        return;
      }
      setPendingMetaConfirmation({
        kind: "campaign",
        campaignId: campaign.id,
        campaignName: campaign.title || campaign.product_name || campaign.id,
        action,
        token: prepared.token,
        preview: prepared.preview,
      });
    } catch {
      setMetaActionError(locale === "en" ? "The result could not be verified. Check the campaign in Meta before retrying." : "Le résultat n’a pas pu être vérifié. Vérifie la campagne dans Meta avant de réessayer.");
    } finally {
      setMetaActionBusy(null);
    }
  }, [locale, metaActionBusy]);
  const runPackAction = useCallback(async (pack: AdVariantPackSummary, action: PackAction, adIndex?: number) => {
    if (packActionBusy) return;
    const busyKey = `${pack.id}:${action}:${adIndex ?? ""}`;
    setPackActionBusy(busyKey);
    setPackActionError(null);
    const endpoint = `/api/ad-variant-packs/${encodeURIComponent(pack.id)}/actions`;
    try {
      const actionBody = { action, ...(adIndex !== undefined ? { adIndex } : {}) };
      const preparedResponse = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phase: "prepare", ...actionBody }) });
      const prepared = await preparedResponse.json().catch(() => null) as { error?: string; token?: string; preview?: MetaActionPreview } | null;
      if (!preparedResponse.ok || !prepared?.token || !prepared.preview) {
        setPackActionError(prepared?.error ?? (en ? "Meta status could not be verified." : "Impossible de vérifier le statut Meta."));
        return;
      }
      setPendingMetaConfirmation({
        kind: "pack",
        packId: pack.id,
        packName: pack.product_name || pack.id,
        action,
        ...(adIndex !== undefined ? { adIndex } : {}),
        token: prepared.token,
        preview: prepared.preview,
      });
    } catch {
      setPackActionError(en ? "The result is ambiguous. Check the affected Meta objects before retrying; Vendeo did not repeat the action." : "Le résultat est ambigu. Vérifie les objets concernés dans Meta avant de réessayer ; Vendeo n’a pas répété l’action.");
    } finally {
      setPackActionBusy(null);
    }
  }, [en, packActionBusy]);
  const confirmPendingMetaAction = useCallback(async () => {
    const pending = pendingMetaConfirmation;
    if (!pending) return;
    if (pending.kind === "campaign") {
      if (metaActionBusy) return;
      setMetaActionBusy(pending.campaignId);
      setMetaActionError(null);
      // La fenêtre reste ouverte (bouton « Veuillez patienter… ») jusqu'à la réponse de Meta.
      try {
        const response = await fetch("/api/chat/campaign-actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phase: "execute", action: pending.action, campaignId: pending.campaignId, token: pending.token, confirmed: true }),
        });
        const result = await response.json().catch(() => null) as { error?: string; campaign?: Partial<AdCampaign> } | null;
        if (!response.ok) {
          setMetaActionError(result?.error ?? (locale === "en" ? "Meta did not confirm this action." : "Meta n’a pas confirmé cette action."));
          return;
        }
        if (result?.campaign) setSelected((current) => current?.id === pending.campaignId ? { ...current, ...result.campaign } : current);
        navigationCache.invalidate();
        void load();
      } catch {
        setMetaActionError(locale === "en" ? "The result could not be verified. Check the campaign in Meta before retrying." : "Le résultat n’a pas pu être vérifié. Vérifie la campagne dans Meta avant de réessayer.");
      } finally {
        setMetaActionBusy(null);
        setPendingMetaConfirmation(null);
      }
      return;
    }
    if (packActionBusy) return;
    const busyKey = `${pending.packId}:${pending.action}:${pending.adIndex ?? ""}`;
    setPackActionBusy(busyKey);
    setPackActionError(null);
    const endpoint = `/api/ad-variant-packs/${encodeURIComponent(pending.packId)}/actions`;
    const actionBody = { action: pending.action, ...(pending.adIndex !== undefined ? { adIndex: pending.adIndex } : {}) };
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phase: "execute", ...actionBody, token: pending.token, confirmed: true }) });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) {
        setPackActionError(result?.error ?? (en ? "Meta did not confirm the action. Check the Pack in Meta before trying again." : "Meta n’a pas confirmé l’action. Vérifie le Pack dans Meta avant de réessayer."));
        return;
      }
      navigationCache.invalidate();
      await load();
    } catch {
      setPackActionError(en ? "The result is ambiguous. Check the affected Meta objects before retrying; Vendeo did not repeat the action." : "Le résultat est ambigu. Vérifie les objets concernés dans Meta avant de réessayer ; Vendeo n’a pas répété l’action.");
    } finally {
      setPackActionBusy(null);
      setPendingMetaConfirmation(null);
    }
  }, [en, load, locale, metaActionBusy, navigationCache, packActionBusy, pendingMetaConfirmation]);
  const openPackDuplicate = useCallback(async (pack: AdVariantPackSummary) => {
    if (packActionBusy) return;
    setPackActionBusy(`${pack.id}:duplicate`);
    setPackActionError(null);
    try {
      const response = await fetch(`/api/ad-variant-packs/${encodeURIComponent(pack.id)}`, { cache: "no-store" });
      const data = await response.json().catch(() => null) as { error?: string; pack?: Record<string, any> } | null;
      if (!response.ok || !data?.pack) {
        setPackActionError(data?.error ?? (en ? "The source Pack could not be loaded." : "Impossible de charger le Pack source."));
        return;
      }
      setDuplicatingPack(data.pack);
    } catch {
      setPackActionError(en ? "The source Pack could not be loaded." : "Impossible de charger le Pack source.");
    } finally {
      setPackActionBusy(null);
    }
  }, [en, packActionBusy]);
  const deleteSelectedCampaign = useCallback(async () => {
    if (!selected || deleting) return;
    const confirmation = locale === "en"
      ? "Delete this campaign? If linked to Meta, deletion will also be requested there. This action cannot be undone."
      : "Supprimer cette campagne ? Si elle est liée à Meta, la suppression sera aussi demandée là-bas. Cette action est irréversible.";
    if (!window.confirm(confirmation)) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/ad-campaigns?id=${encodeURIComponent(selected.id)}`, { method: "DELETE" });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) {
        setDeleteError(result?.error ?? (locale === "en" ? "The campaign was not deleted." : "La campagne n’a pas été supprimée."));
        return;
      }
      navigationCache.invalidate();
      closeDetail();
      void load();
    } catch {
      setDeleteError(locale === "en" ? "Could not confirm the deletion. The campaign remains in Vendeo." : "Impossible de confirmer la suppression. La campagne est conservée dans Vendeo.");
    } finally {
      setDeleting(false);
    }
  }, [closeDetail, deleting, load, locale, navigationCache, selected]);
  const recoverMedia = async (campaign: AdCampaign) => {
    if (campaign.platform === "meta" && campaign.external_campaign_id) {
      await fetch(`/api/ad-campaigns/${campaign.id}/status`, { cache: "no-store" }).catch(() => null);
    }
    await load();
  };

  // Revalidate linked campaigns and Packs for remote status/creative changes.
  // IDs are stable so cache refreshes do not continuously restart polling.
  const monitoredIds = [...new Set(campaigns.filter((campaign) => campaign.platform === "meta" && campaign.external_campaign_id && !["archived", "deleted"].includes(getMetaCampaignLifecycle(campaign.status, campaign.external_error) ?? "")).map((campaign) => campaign.id))].sort();
  const monitoredPackIds = [...new Set(currentVariantPacks.filter((pack) => pack.status === "completed" && pack.checkpoints?.activated === true).map((pack) => pack.id))].sort();
  const campaignsRef = useRef(campaigns);
  campaignsRef.current = campaigns;
  const monitoredKey = `campaigns:${monitoredIds.join(",")}|packs:${monitoredPackIds.join(",")}`;
  const refresh = useCallback(async () => {
    if (refreshInFlight.current) { refreshRequested.current = true; return; }
    refreshInFlight.current = true;
    try {
      // Les campagnes diffusées (ou en vérification) d'abord : ce sont celles dont un statut périmé
      // induit en erreur. On recharge la liste dès le premier lot pour que l'écran se corrige vite.
      const urgent = new Set(campaignsRef.current.filter((campaign) => ["active", "review", "preparing", "unknown"].includes(campaign.status)).map((campaign) => campaign.id));
      const orderedIds = [...monitoredIds.filter((id) => urgent.has(id)), ...monitoredIds.filter((id) => !urgent.has(id))];
      for (let i = 0; i < orderedIds.length; i += 5) {
        await Promise.all(orderedIds.slice(i, i + 5).map((id) => fetch(`/api/ad-campaigns/${id}/status`, { cache: "no-store" }).catch(() => null)));
        if (i === 0 && orderedIds.length > 5) await load();
      }
      for (let i = 0; i < monitoredPackIds.length; i += 5) {
        await Promise.all(monitoredPackIds.slice(i, i + 5).map((id) => fetch(`/api/ad-variant-packs/${id}/status`, { cache: "no-store" }).catch(() => null)));
      }
      await load();
    } finally {
      refreshInFlight.current = false;
      if (refreshRequested.current) {
        refreshRequested.current = false;
        window.setTimeout(() => { if (latestRefresh.current) void latestRefresh.current(); }, 0);
      }
    }
  }, [load, monitoredIds.join(","), monitoredPackIds.join(",")]);
  latestRefresh.current = refresh;
  useEffect(() => {
    if (!monitoredIds.length && !monitoredPackIds.length) return;
    let disposed = false;
    const intervalMs = 3 * 60_000;
    const refreshWhenDue = () => {
      const hasNewObjects = monitoredKey !== lastAutoRefreshKey.current;
      if (disposed || document.visibilityState !== "visible" || !document.hasFocus() || (!hasNewObjects && Date.now() - lastAutoRefreshAt.current < intervalMs)) return;
      lastAutoRefreshKey.current = monitoredKey;
      lastAutoRefreshAt.current = Date.now();
      void refresh();
    };
    refreshWhenDue();
    const interval = window.setInterval(refreshWhenDue, intervalMs);
    document.addEventListener("visibilitychange", refreshWhenDue);
    window.addEventListener("focus", refreshWhenDue);
    return () => { disposed = true; window.clearInterval(interval); document.removeEventListener("visibilitychange", refreshWhenDue); window.removeEventListener("focus", refreshWhenDue); };
  }, [monitoredKey, refresh]);

  const selectedMetaAction = selected ? getMetaControlAction(selected) : null;
  if (!storeId) return null;

  return (
    <>
    <section className="app-card ad-campaigns-list">
      <div className="card-head">
        <div><h2>{t("campaigns.title")}</h2></div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-ghost compact-action" onClick={() => void refresh()} aria-label={t("campaigns.refresh")}>
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {/* Skeleton uniquement au premier chargement : lors d'un rafraîchissement (bouton ou auto-sync
          des campagnes en revue), la liste déjà affichée reste en place au lieu de clignoter. */}
      {campaigns.length === 0 && currentVariantPacks.length === 0 && (loading || (includeVariantPacks && variantPacksQuery.loading)) ? (
        <SkeletonRows count={2} label={t("campaigns.loading")} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
          {currentCampaigns.length > 0 && currentVariantPacks.length > 0 ? <h3 className="ad-campaign-group-title">{en ? "Standard campaigns" : "Campagnes standard"}</h3> : null}
          {currentCampaigns.slice(0, showAll ? currentCampaigns.length : 3).map((c) => {
            const metaPausedMessage = getMetaPausedReason(c.external_error);
            const lifecycle = getMetaCampaignLifecycle(c.status, c.external_error);
            const statusKey = lifecycle ?? (metaPausedMessage ? "meta_paused" : c.platform === "meta" && c.status === "active" ? "meta_active" : c.status);
            const meta = STATUS_META[statusKey] ?? { label: c.status, bg: "#F3F4F6", fg: "#374151" };
            const canResume = !lifecycle && (c.status === "draft" || c.status === "paused" || c.status === "autopilot_paused" || c.status === "paid");
            return (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(c)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openDetail(c);
                  }
                }}
                className="ad-campaign-row"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                  padding: "12px 14px",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                   <span style={{ fontSize: 13, textAlign: "left", fontWeight: 700 }}>{c.title || c.product_name || c.product_id}</span>
                  <span className="hint-line">
                    {c.platform === "meta" ? "Meta" : c.platform === "pinterest" ? "Pinterest" : "TikTok"}{c.objective === "sales" && c.effective_objective === "traffic" ? ` · ${t("adsExtra.traffic_without_pixel")}` : ""} · {Number(c.daily_budget).toLocaleString(locale)} $/{locale === "en" ? "day" : "j"} · {c.is_continuous ? (locale === "en" ? "continuous" : "continue") : `${c.duration_days} ${locale === "en" ? "days" : "j"}`}{c.start_at && new Date(c.start_at).getTime() > Date.now() ? ` · ${locale === "en" ? "starts" : "début"} ${new Date(c.start_at).toLocaleString(locale === "en" ? "en-GB" : "fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}
                  </span>
                  {c.performance ? <span className="hint-line" style={{ fontWeight: 600, color: "#3730A3" }}>{en ? "Spent" : "Dépensé"} : {formatAdMoney(c.performance.spend, c.performance.currency)}</span> : null}
                  {/* /launch garde le statut "paid" (jamais "error") apres un refus Meta/TikTok,
                      donc le motif doit aussi s'afficher sur "paid". "rejected" est le refus
                      survenu après diffusion (retour async de mapMetaEffectiveStatus) : même
                      logique, le motif doit rester visible dans la liste sans ouvrir le détail. */}
                  {(c.status === "error" || c.status === "paid" || c.status === "rejected" || metaPausedMessage) && c.external_error && !isPlainMetaPause(c.external_error) ? (
                    <span className="hint-line" style={{ color: metaPausedMessage ? "#92400E" : "#991B1B" }}>{metaPausedMessage ?? campaignErrorMessage(c.external_error, locale, t, c.platform)}</span>
                  ) : null}
                </div>
                <div className="ad-campaign-actions">
                  {c.media_url ? <CampaignMedia className="ad-campaign-thumb" src={c.media_url} alt={t("adsExtra.poster_alt")} unavailableLabel={locale === "en" ? "Preview unavailable" : "Aperçu indisponible"} onUnavailable={() => recoverMedia(c)} style={{ width: 42, height: 42, borderRadius: 7, border: "1px solid var(--line)" }} /> : null}
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: "4px 10px",
                      borderRadius: 999,
                      background: meta.bg,
                      color: meta.fg,
                      whiteSpace: "normal",
                    }}
                  >
                    {statusLabels[statusKey] ?? meta.label}
                  </span>
                  <button type="button" className="btn btn-ghost ad-campaign-duplicate" title={t("adsExtra.duplicate")} aria-label={t("adsExtra.duplicate")} onClick={(event) => { event.stopPropagation(); setDuplicating(c); }}>
                    <CopyPlus size={14} /> <span>{t("adsExtra.duplicate")}</span>
                  </button>
                  {canResume ? (
                    <button type="button" className="btn btn-dark" disabled={metaActionBusy === c.id} onClick={(event) => { event.stopPropagation(); if (getMetaControlAction(c) === "activate") { metaActionTriggerRef.current = event.currentTarget; void runMetaAction(c, "activate"); } else setResuming(c); }}>
                      {metaActionBusy === c.id ? <WaitLabel en={en} /> : <><PlayCircle size={14} /> {c.status === "paused" || c.status === "autopilot_paused" ? t("adsExtra.resume") : t("campaigns.launch")}</>}
                    </button>
                   ) : null}
                </div>
              </div>
            );
          })}
          {currentCampaigns.length > 3 ? <button type="button" className="btn btn-ghost" onClick={() => setShowAll((value) => !value)}>{showAll ? t("campaigns.reduce") : t("campaigns.more", { count: currentCampaigns.length - 3 })}</button> : null}
          {packActionError ? <p role="alert" className="hint-line" style={{ color: "#991B1B" }}>{packActionError}</p> : null}
          {includeVariantPacks && currentVariantPacks.length > 0 ? <section className="ad-variant-pack-list" aria-label={en ? "Variant packs" : "Packs de variantes"}>
            <h3 className="ad-campaign-group-title">{en ? "Variant packs" : "Packs de variantes"}</h3>
            {currentVariantPacks.map((pack) => {
              const variants = Array.isArray(pack.variants) ? pack.variants : [];
              const adSetCount = Array.isArray(pack.checkpoints?.adsets) ? pack.checkpoints.adsets.length : null;
              const structure = adSetCount === null
                ? `${variants.length} ${en ? "ads" : "publicités"}`
                : `${adSetCount} ${en ? (adSetCount === 1 ? "ad set" : "ad sets") : (adSetCount === 1 ? "ensemble" : "ensembles")} · ${variants.length} ${en ? (variants.length === 1 ? "ad" : "ads") : (variants.length === 1 ? "publicité" : "publicités")}`;
              const budget = Number(pack.daily_budget);
              const metaState = pack.checkpoints?.meta_state;
              const status = getVariantPackStatus(pack, en, statusLabels);
              const hasRejectedAd = Boolean(metaState?.ads?.some((ad) => ad.status === "rejected"));
              const groupAction = metaState?.status === "active" || metaState?.status === "review" || metaState?.status === "preparing" ? "pause" : metaState?.status === "paused" && !hasRejectedAd ? "activate" : null;
              const packBusy = Boolean(packActionBusy?.startsWith(`${pack.id}:`));
              return <article key={pack.id} className="ad-variant-pack-card">
                <div className="ad-variant-pack-header"><div className="ad-variant-pack-heading"><span className="ad-variant-pack-kicker">{en ? "Grouped campaign" : "Campagne groupée"}</span><strong>{pack.product_name}</strong><span className="hint-line">{structure}{Number.isFinite(budget) ? ` · ${en ? "total" : "budget total"} ${budget.toFixed(2)} USD/${en ? "day" : "jour"}` : ""}{Number.isInteger(pack.duration_days) ? ` · ${pack.duration_days} ${en ? "days" : "jours"}` : ""}</span></div><span className="ad-variant-pack-status">{status}</span></div>
                <div className="ad-variant-pack-variants">{variants.map((variant, index) => {
                  const media = Array.isArray(variant.media) ? variant.media : [];
                  const format = variant.format === "carousel" ? (en ? "Carousel" : "Carrousel") : variant.format === "video" ? "Vidéo" : (en ? "Image" : "Image");
                  const adStatus = metaState?.ads?.[index]?.status;
                  const adAction = adStatus === "active" || adStatus === "review" || adStatus === "preparing" ? "pause-ad" : adStatus === "paused" ? "activate-ad" : null;
                  const adActionLabel = adAction === "pause-ad" ? (en ? "Pause ad" : "Mettre en pause") : (en ? "Activate ad" : "Activer la pub");
                  return <div key={variant.id} className="ad-variant-pack-variant" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    {media[0] ? variant.format === "video" ? <video src={media[0]} muted playsInline preload="metadata" aria-label={`${en ? "Preview" : "Aperçu"} — ${variant.angle}`} /> : <img src={media[0]} alt={`${en ? "Creative" : "Visuel"} — ${variant.angle}`} loading="lazy" /> : <span className="ad-variant-pack-no-media">{en ? "No preview" : "Sans visuel"}</span>}
                    <span className="ad-variant-pack-variant-copy"><strong>{variant.angle || (en ? `Variant ${index + 1}` : `Variante ${index + 1}`)}</strong><small>{format}{media.length > 1 ? ` · ${media.length} images` : ""}{adStatus ? ` · ${statusLabels[adStatus] ?? STATUS_META[adStatus]?.label ?? adStatus}` : ""}</small></span>
                    {adAction ? <button type="button" className="btn btn-ghost" disabled={packBusy} aria-label={`${adActionLabel} — ${variant.angle || index + 1}`} onClick={(event) => { metaActionTriggerRef.current = event.currentTarget; void runPackAction(pack, adAction, index); }}>{adAction && packActionBusy === `${pack.id}:${adAction}:${index}` ? <WaitLabel en={en} /> : <>{adAction === "pause-ad" ? <PauseCircle size={14} /> : <PlayCircle size={14} />}{adActionLabel}</>}</button> : null}
                  </div>;
                })}</div>
                <p className="ad-variant-pack-footnote">{pack.status === "completed" && pack.checkpoints?.activated === true
                  ? metaState?.sync_error
                    ? (en ? "Meta status could not be verified. Refresh before relying on the displayed state." : "Le statut Meta n’a pas pu être vérifié. Actualise avant de te fier à l’état affiché.")
                    : !metaState?.status
                      ? (en ? "Meta delivery status is synchronizing. A confirmed launch does not mean the ads are currently delivering." : "Le statut de diffusion Meta est en cours de synchronisation. Un lancement confirmé ne signifie pas que les publicités diffusent actuellement.")
                    : metaState.status === "unknown"
                      ? (en ? "Meta’s current status is unknown; no active delivery is assumed." : "Le statut actuel chez Meta est inconnu ; aucune diffusion active n’est supposée.")
                      : metaState.status === "paused" && hasRejectedAd
                        ? (en ? "At least one Pack ad was rejected by Meta; correct it before reactivating the whole Pack." : "Meta a refusé au moins une publicité du Pack ; corrige-la avant de réactiver tout le Pack.")
                      : (en ? "Current status synchronized from Meta." : "Statut actuel synchronisé depuis Meta.")
                  : pack.status === "blocked"
                    ? (en ? "Vendeo blocked this pack before confirming its launch." : "Vendeo indique que ce Pack a été bloqué avant confirmation de son lancement.")
                    : (en ? "Vendeo has no confirmed delivery status for this pack yet." : "Vendeo n’a pas encore de statut de diffusion confirmé pour ce Pack.")}</p>
                <div className="ad-variant-pack-actions" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                  {groupAction ? <button type="button" className="btn btn-ghost" disabled={packBusy} onClick={(event) => { metaActionTriggerRef.current = event.currentTarget; void runPackAction(pack, groupAction); }}>{packActionBusy === `${pack.id}:${groupAction}:` ? <WaitLabel en={en} /> : <>{groupAction === "pause" ? <PauseCircle size={14} /> : <PlayCircle size={14} />}{groupAction === "pause" ? (en ? "Pause Pack" : "Mettre le Pack en pause") : (en ? "Resume Pack" : "Réactiver le Pack")}</>}</button> : null}
                  <button type="button" className="btn btn-ghost" disabled={packBusy} onClick={() => void openPackDuplicate(pack)}><CopyPlus size={14} />{en ? "Duplicate" : "Dupliquer"}</button>
                  {pack.status === "completed" && pack.checkpoints?.activated === true ? <button type="button" className="btn btn-danger-ghost" disabled={packBusy} onClick={(event) => { metaActionTriggerRef.current = event.currentTarget; void runPackAction(pack, "delete"); }}><Trash2 size={14} />{en ? "Delete from Vendeo & Meta" : "Supprimer dans Vendeo et Meta"}</button> : null}
                </div>
              </article>;
            })}
          </section> : null}
          {currentCampaigns.length === 0 && currentVariantPacks.length === 0 && !variantPacksQuery.error ? <p className="hint-line">{t("campaigns.empty")}</p> : null}
          {includeVariantPacks && variantPacksQuery.error ? <p role="status" className="hint-line">{en ? "Variant packs could not be loaded. Standard campaigns are still available." : "Les Packs de variantes n’ont pas pu être chargés. Les campagnes standard restent disponibles."}</p> : null}
        </div>
      )}
      {resuming ? (
        <ResumeCampaignModal
          campaignId={resuming.id}
          platform={resuming.platform}
          initialStatus={resuming.status as "draft" | "paused" | "autopilot_paused" | "paid"}
          initialError={getMetaPausedReason(resuming.external_error) ?? resuming.external_error}
          onClose={() => setResuming(null)}
          onCorrection={(message) => {
            const campaign = resuming;
            setResuming(null);
            setCorrectionFromDetail(false);
            if (campaign) setCorrecting({ ...campaign, external_error: message ?? campaign.external_error });
          }}
          onLaunched={() => {
            // Keep the confirmed 100% result visible until the user closes it.
            navigationCache.invalidate();
            void load();
          }}
        />
      ) : null}
      {duplicating && storeId ? (
        <LaunchAdWizard
          key={`duplicate:${duplicating.id}`}
          storeId={storeId}
          plan={plan}
          duplicateCampaign={duplicating}
          onClose={() => setDuplicating(null)}
          onLaunched={() => { navigationCache.invalidate(); void load(); }}
        />
      ) : null}
      {duplicatingPack && storeId ? (
        <VariantPackWizard
          key={`duplicate-pack:${duplicatingPack.id}`}
          storeId={storeId}
          duplicatePack={duplicatingPack as any}
          draftStorageKey={`vendeo_ad_variant_pack_duplicate_${duplicatingPack.id}`}
          onClose={() => setDuplicatingPack(null)}
          onLaunched={() => { navigationCache.invalidate(); void load(); }}
        />
      ) : null}
      {correcting && storeId ? (
        <LaunchAdWizard
          storeId={storeId}
          plan={plan}
          editCampaign={correcting}
          editNotice={correcting.external_error ? (getMetaPausedReason(correcting.external_error) ?? campaignErrorMessage(correcting.external_error, locale, t, correcting.platform)) : null}
          onClose={() => {
            const campaign = correcting;
            setCorrecting(null);
            if (correctionFromDetail && campaign) openDetail(campaign);
            setCorrectionFromDetail(false);
          }}
          onEdited={() => {
            const edited = correcting;
            setCorrecting(null);
            setCorrectionFromDetail(false);
            void load();
            if (["draft", "paid", "paused", "autopilot_paused", "rejected"].includes(edited.status)) setResuming({ ...edited, external_error: null });
            else openDetail({ ...edited, external_error: null });
          }}
        />
      ) : null}
      {selected ? createPortal(
        <div className="ad-campaign-detail-backdrop" onClick={closeDetail}>
          <div className="app-card ad-campaign-detail" role="dialog" aria-modal="true" aria-labelledby="campaign-detail-title" onClick={(event) => event.stopPropagation()}>
            <div className="card-head campaign-modal-head ad-campaign-detail-header"><div><span className="eyebrow">{t("campaigns.detail")}</span><h2 id="campaign-detail-title">{selected.title || selected.product_name || selected.product_id}</h2></div><button type="button" className="compact-icon-button" onClick={closeDetail} aria-label={t("campaigns.close")}><X size={16} /></button></div>
            <div className="ad-campaign-detail-content">
            {selected.media_url ? <CampaignMedia src={selected.media_url} alt={t("campaigns.preview")} unavailableLabel={locale === "en" ? "Preview unavailable" : "Aperçu indisponible"} controls onUnavailable={() => recoverMedia(selected)} style={{ width: "100%", maxHeight: 260, borderRadius: 10, marginBottom: 14 }} /> : null}
            {selected.performance ? (
              <div className="ad-campaign-spend" style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "#EEF2FF", border: "1px solid #C7D2FE" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12 }}>
                  <div><div className="hint-line">{en ? "Amount spent" : "Montant dépensé"}</div><strong style={{ fontSize: 20, color: "#3730A3" }}>{formatAdMoney(selected.performance.spend, selected.performance.currency)}</strong></div>
                  <div><div className="hint-line">Impressions</div><strong>{selected.performance.impressions.toLocaleString(en ? "en-US" : "fr-FR")}</strong></div>
                  <div><div className="hint-line">{en ? "Clicks" : "Clics"}</div><strong>{selected.performance.clicks.toLocaleString(en ? "en-US" : "fr-FR")}</strong></div>
                  <div><div className="hint-line">{en ? "Website purchases" : "Achats sur site web"}</div><strong>{selected.performance.purchases.toLocaleString(en ? "en-US" : "fr-FR")}</strong></div>
                  <div><div className="hint-line">{en ? "Cost per website purchase" : "Coût par achat sur site web"}</div><strong>{selected.performance.purchases > 0 ? formatAdMoney(selected.performance.spend / selected.performance.purchases, selected.performance.currency) : "—"}</strong></div>
                </div>
                {selected.performance.updated_at ? <p className="hint-line" style={{ margin: "10px 0 0" }}>{en ? "Synced from Meta" : "Synchronisé depuis Meta"} · {new Date(selected.performance.updated_at).toLocaleString(en ? "en-US" : "fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</p> : null}
              </div>
            ) : null}
            {editing ? <EditCampaignForm campaign={selected} saving={saving} onCancel={() => setEditing(false)} onSave={async (updates) => { setSaving(true); const response = await fetch(`/api/ad-campaigns/${selected.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updates) }); const result = await response.json().catch(() => null); setSaving(false); if (!response.ok) return; navigationCache.invalidate(); setSelected((current) => current ? { ...current, ...updates, external_error: current.external_error } : current); setEditing(false); void load(); }} /> : <div style={{ display: "grid", gap: 8, fontSize: 13 }}><div><strong>{t("campaigns.network")}</strong> {selected.platform === "meta" ? "Facebook / Instagram" : selected.platform === "pinterest" ? "Pinterest" : "TikTok"}</div><div><strong>{t("campaigns.objective")}</strong> {selected.objective}</div><div><strong>{t("campaigns.audience")}</strong> {formatGeoTargetingSummary(selected.geo_targeting?.country_groups, selected.countries, locale)} · {selected.min_age || 18}-{selected.max_age || 65} {" "}{t("finalExtra.text68")}</div><div><strong>{t("campaigns.budget")}</strong> {Number(selected.daily_budget).toLocaleString("fr-FR")} {" "}{t("finalExtra.text69")}{" "}{selected.is_continuous ? (locale === "en" ? "· continuous delivery" : "· diffusion continue") : <>{selected.duration_days} {" "}{t("sweep1.text330")}</>}{selected.start_at && new Date(selected.start_at).getTime() > Date.now() ? <> · {locale === "en" ? "starts" : "début"} {new Date(selected.start_at).toLocaleString(locale === "en" ? "en-GB" : "fr-FR", { dateStyle: "short", timeStyle: "short" })}</> : null}</div>{selected.destination_url ? <div><strong>{t("campaigns.link")}</strong> {selected.destination_url}</div> : null}</div>}
            {selected.external_error && !isPlainMetaPause(selected.external_error) ? (
              <div style={{ marginTop: 14, padding: 12, borderRadius: 10, background: isMetaPausedReason(selected.external_error) ? "#FFFBEB" : "#FEE2E2", color: isMetaPausedReason(selected.external_error) ? "#92400E" : "#991B1B", fontSize: 13 }}>
                <strong>{isMetaPausedReason(selected.external_error) ? (locale === "en" ? "Paused by Meta:" : "En pause chez Meta :") : t("ads.errors.reason")}</strong> {getMetaPausedReason(selected.external_error) ?? campaignErrorMessage(selected.external_error, locale, t, selected.platform)}
                <br />
                <span>
                  {isMetaPausedReason(selected.external_error) ? (locale === "en" ? "Check the account, campaign and billing in Meta Ads Manager, then relaunch from My campaigns." : "Vérifie le compte, la campagne et la facturation dans Meta Ads Manager, puis relance depuis Mes campagnes.") : selected.status === "rejected" ? t("ads.errors.rejectedHelp") : t("ads.errors.otherHelp")}
                </span>
              </div>
            ) : null}
            {metaActionError ? <div role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>{metaActionError}</div> : null}
            {deleteError ? <div role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 10, background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>{deleteError}</div> : null}
            {selectedMetaAction === "pause" ? (
              <div className="ad-campaign-modal-actions">
                <button type="button" className="btn btn-ghost" disabled={metaActionBusy === selected.id} onClick={(event) => { metaActionTriggerRef.current = event.currentTarget; void runMetaAction(selected, selectedMetaAction); }}>
                  {metaActionBusy === selected.id ? <WaitLabel en={en} /> : <>
                    {selectedMetaAction === "pause" ? <PauseCircle size={15} /> : <PlayCircle size={15} />}
                    {selectedMetaAction === "pause" ? t("adsExtra.pauseCampaign") : t("adsExtra.activateCampaign")}
                  </>}
                </button>
              </div>
            ) : null}
            <div className="ad-campaign-modal-actions">
              {!getMetaCampaignLifecycle(selected.status, selected.external_error) && !["review", "preparing", "unknown", "active"].includes(selected.status) ? <button type="button" className="btn btn-ghost" onClick={() => { setEditing(false); setCorrectionFromDetail(true); setCorrecting(selected); closeDetail(); }}>{t("ads.correction.edit")}</button> : null}
              <button type="button" className="btn btn-ghost ad-campaign-duplicate" title={t("adsExtra.duplicate")} aria-label={t("adsExtra.duplicate")} onClick={() => { setEditing(false); setDuplicating(selected); closeDetail(); }}><CopyPlus size={14} /><span>{t("adsExtra.duplicate")}</span></button>
              {!getMetaCampaignLifecycle(selected.status, selected.external_error) && (selected.status === "draft" || selected.status === "paid" || selected.status === "paused" || selected.status === "autopilot_paused") ? <button type="button" className="btn btn-dark" style={{ flex: 1 }} disabled={metaActionBusy === selected.id} onClick={(event) => { if (selectedMetaAction === "activate") { metaActionTriggerRef.current = event.currentTarget; void runMetaAction(selected, "activate"); return; } closeDetail(); setResuming(selected); }}>{selected.status === "draft" ? t("ads.launchButton") : t("adsExtra.resume")}</button> : null}
              {!getMetaCampaignLifecycle(selected.status, selected.external_error) ? <button type="button" className="btn btn-danger-ghost" disabled={deleting} onClick={() => void deleteSelectedCampaign()}>{deleting ? t("adsExtra.actionInProgress") : t("ads.correction.deleteCampaign")}</button> : null}
            </div>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
      {pendingMetaConfirmation ? createPortal(
        <MetaActionConfirmationDialog
          locale={locale}
          pending={pendingMetaConfirmation}
          busy={pendingMetaConfirmation.kind === "campaign"
            ? metaActionBusy === pendingMetaConfirmation.campaignId
            : packActionBusy === `${pendingMetaConfirmation.packId}:${pendingMetaConfirmation.action}:${pendingMetaConfirmation.adIndex ?? ""}`}
          confirmButtonRef={metaActionConfirmButtonRef}
          onCancel={() => { if (!metaActionBusy && !packActionBusy) setPendingMetaConfirmation(null); }}
          onConfirm={() => void confirmPendingMetaAction()}
        />,
        document.body,
      ) : null}
    </section>
    </>
  );
}

/** Spinner + « Veuillez patienter… » affiché pendant qu'une pause / reprise est appliquée chez Meta. */
function WaitLabel({ en }: { en: boolean }) {
  return <><Loader2 size={14} className="meta-action-spinner" aria-hidden="true" />{en ? "Please wait…" : "Veuillez patienter…"}</>;
}

function MetaActionConfirmationDialog({
  locale,
  pending,
  busy,
  confirmButtonRef,
  onCancel,
  onConfirm,
}: {
  locale: string;
  pending: PendingMetaConfirmation;
  busy: boolean;
  confirmButtonRef: { current: HTMLButtonElement | null };
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const en = locale === "en";
  const parsed = pending.kind === "campaign" ? parseMetaActionWarning(pending.preview.warning) : null;
  const isPause = pending.action === "pause" || pending.action === "pause-ad";
  const isActivate = pending.action === "activate" || pending.action === "activate-ad";
  const isDelete = pending.action === "delete";
  const requestedStatus = parsed?.requestedStatus ?? (isPause ? "PAUSED" : isActivate ? "ACTIVE" : (en ? "DELETE" : "SUPPRESSION"));
  const title = pending.kind === "campaign"
    ? (isPause ? (en ? "Pause this campaign?" : "Mettre cette campagne en pause ?") : (en ? "Activate this campaign?" : "Activer cette campagne ?"))
    : isDelete
      ? (en ? "Delete this Pack from Vendeo and Meta?" : "Supprimer ce Pack de Vendeo et Meta ?")
      : pending.action === "pause-ad" || pending.action === "activate-ad"
        ? (isPause ? (en ? "Pause this Pack ad?" : "Mettre cette publicité du Pack en pause ?") : (en ? "Activate this Pack ad?" : "Réactiver cette publicité du Pack ?"))
        : (isPause ? (en ? "Pause this Pack?" : "Mettre ce Pack en pause ?") : (en ? "Activate this Pack?" : "Réactiver ce Pack ?"));
  const actionLabel = isDelete
    ? (en ? "Confirm deletion" : "Confirmer la suppression")
    : isPause
      ? (en ? "Confirm pause" : "Confirmer la pause")
      : (en ? "Confirm activation" : "Confirmer l’activation");
  const entityLabel = pending.kind === "campaign"
    ? (en ? "Campaign" : "Campagne")
    : pending.action === "pause-ad" || pending.action === "activate-ad"
      ? (en ? "Variant pack" : "Pack de variantes")
      : (en ? "Variant pack" : "Pack de variantes");
  const currentStatusLabel = pending.kind === "pack" && (pending.action === "pause-ad" || pending.action === "activate-ad")
    ? (en ? "Pack status" : "Statut du Pack")
    : (en ? "Current status" : "Statut actuel");
  const requestedStatusLabel = isDelete ? (en ? "Requested action" : "Action demandée") : (en ? "Requested status" : "Statut demandé");
  const entityName = pending.preview.name || (pending.kind === "campaign" ? pending.campaignName : pending.packName);

  return (
    <div className="meta-action-confirm-backdrop" onClick={onCancel}>
      <section
        className="meta-action-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="meta-action-confirm-title"
        aria-describedby="meta-action-confirm-description"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
            return;
          }
          if (event.key !== "Tab") return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
          const first = buttons[0];
          const last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <div className="meta-action-confirm-heading">
          <span className="meta-action-confirm-icon" aria-hidden="true">
            {isDelete ? <Trash2 size={23} /> : isPause ? <PauseCircle size={23} /> : <PlayCircle size={23} />}
          </span>
          <div>
            <span className="meta-action-confirm-kicker">Vendeo · Meta</span>
            <h2 id="meta-action-confirm-title">{title}</h2>
          </div>
        </div>
        <p id="meta-action-confirm-description" className="meta-action-confirm-description">
          {en ? "Review the exact changes before continuing." : "Vérifie les changements exacts avant de continuer."}
        </p>
        <div className="meta-action-confirm-campaign">
          <span>{entityLabel}</span>
          <strong>{entityName}</strong>
          <span className="meta-action-confirm-platform">Meta</span>
        </div>
        <div className="meta-action-confirm-statuses">
          <div>
            <span>{currentStatusLabel}</span>
            <strong>{pending.preview.currentStatus || (en ? "Not reported" : "Non renseigné")}</strong>
          </div>
          <div className="is-requested">
            <span>{requestedStatusLabel}</span>
            <strong>{requestedStatus}</strong>
          </div>
        </div>
        {parsed ? (
          <>
            <div className="meta-action-confirm-targets">
              <span className="meta-action-confirm-label">{en ? "Meta objects affected" : "Objets Meta concernés"}</span>
              <dl>
                {parsed.targets.map((target) => (
                  <div key={target.label}>
                    <dt>{en ? ({ Campagne: "Campaign", Ensemble: "Ad set", Publicité: "Ad" }[target.label] ?? target.label) : target.label}</dt>
                    <dd><code>{target.value}</code></dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="meta-action-confirm-budget">
              <span className="meta-action-confirm-label">Budget</span>
              <p>{parsed.budget}</p>
            </div>
            <div className="meta-action-confirm-rules">
              <Info size={18} aria-hidden="true" />
              <p>{en ? "Associated automatic budget rules will be disabled." : "Les règles automatiques de budget associées seront désactivées."}</p>
            </div>
          </>
        ) : pending.preview.warning ? (
          <div className="meta-action-confirm-fallback">
            <span className="meta-action-confirm-label">{en ? "Action details" : "Détails de l’action"}</span>
            <p>{pending.preview.warning}</p>
          </div>
        ) : null}
        {busy ? <p className="meta-action-confirm-wait" role="status" aria-live="polite">{en ? "Please wait, Meta is applying the change. This can take a few seconds." : "Veuillez patienter, Meta applique le changement. Cela peut prendre quelques secondes."}</p> : null}
        <div className="meta-action-confirm-actions">
          <button type="button" className="meta-action-confirm-cancel" onClick={onCancel} disabled={busy}>
            {en ? "Cancel" : "Annuler"}
          </button>
          <button type="button" className={`meta-action-confirm-submit${isDelete ? " is-danger" : ""}`} onClick={onConfirm} disabled={busy} ref={confirmButtonRef}>
            {busy ? <WaitLabel en={en} /> : actionLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

function EditCampaignForm({ campaign, saving, onCancel, onSave }: { campaign: AdCampaign; saving: boolean; onCancel: () => void; onSave: (updates: Record<string, unknown>) => Promise<void> }) {
  const { t } = useI18n();
  const [text, setText] = useState(campaign.ad_text || "");
  const [title, setTitle] = useState(campaign.title || "");
  const [link, setLink] = useState(campaign.destination_url || "");
  return <form style={{ display: "grid", gap: 10 }} onSubmit={(event) => { event.preventDefault(); void onSave({ title, ad_text: text, destination_url: link }); }}><label className="hint-line">{t("adminComplete.title")}<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><label className="hint-line">{t("ads.correction.adText")}<textarea value={text} onChange={(event) => setText(event.target.value)} rows={4} required /></label><label className="hint-line">{t("ads.correction.destination")}<input value={link} onChange={(event) => setLink(event.target.value)} required /></label><div style={{ display: "flex", gap: 8 }}><button type="button" className="btn btn-ghost" onClick={onCancel}>{t("workspaceExtra.cancel")}</button><button type="submit" className="btn btn-dark" disabled={saving}>{saving ? t("ads.correction.saving") : t("optionsExtra.text62")}</button></div></form>;
}
