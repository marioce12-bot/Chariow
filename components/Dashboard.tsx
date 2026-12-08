"use client";

import Link from "next/link";
import Image from "next/image";
import { BarChart3, CreditCard, Settings, Store, Grid2X2, Lightbulb, Brain, Palette, LogOut, Megaphone, FileText, WifiOff } from "lucide-react";


import { ChatView } from "@/components/ChatView";
import type { ChatNavigationSection } from "@/components/chat/navigation-intent";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { useSearchParams } from "next/navigation";
import { disablePushSubscription } from "@/lib/push/browser";

import "@/app/settings-mobile.css";
import "@/app/dashboard-navigation.css";
import { DashboardHeaderNavigation, DashboardPrimaryNavigation } from "./dashboard/DesktopNavigation";
import { type PlanId } from "@/lib/plans";
import {
  ImpactFinancierCard,
  LaunchAdBar,
  CampaignCrossTable,
  DiagnosticBoutique,
  type CampaignRow,
  type CampaignVerdictBadge,
  type DiagnosticCard,
} from "@/components/vendeo";



import { LaunchAdWizard } from "@/components/vendeo/wizard";
import { CampaignModeDialog, VariantPackWizard } from "@/components/vendeo/AdVariantPackWizard";


import type { EditableCampaign } from "@/components/vendeo/wizard/types";
import { useI18n } from "@/lib/i18n/i18n";
import { clearUsageSessionStorage, useUsageTracking } from "@/components/useUsageTracking";
import { SESSION_STORAGE_PROMPT_KEY, MetricHelp, ChannelBadge, type StoreData, type SubscriptionData, type ProductData, type AnalyticsData } from "./dashboard/shared";
import { StudioView, MarketRadarView, AdsView, MobileSettingsView, StoresView, SubscriptionView, Reports } from "./dashboard/sections";
import { AdPerformanceView } from "./dashboard/AdPerformanceView";
import { usePerformanceRecommendationBadges } from "./dashboard/usePerformanceRecommendationBadges";
import { OverviewHome } from "./dashboard/OverviewHome";
import { DashboardSkeleton } from "./dashboard/Skeleton";
import { DashboardStoreSelector } from "./dashboard/StoreSelector";
import "@/app/dashboard-refinement.css";
import { useMobileNavVisibility } from "./dashboard/useMobileNavVisibility";
import { StoreConnectionGate, hasConnectedCommerceStore, shouldShowStoreConnectionGate, STORE_ONBOARDING_STORAGE_KEY } from "./dashboard/StoreConnectionGate";
import { SaleCelebration } from "./dashboard/SaleCelebration";
import { ReferralBonusPopup } from "./dashboard/ReferralBonusPopup";
import { FirstStoreWelcome } from "./dashboard/FirstStoreWelcome";
import { hasActivePaidTrainingSubscription, shouldShowRecurringTrainingWelcome, TrainingWelcome } from "./dashboard/TrainingWelcome";
import { StudioHomeOnboarding, type StudioCreationMode } from "./dashboard/StudioHomeOnboarding";
import { NotificationCenter } from "./NotificationCenter";
import { NotificationsView } from "./NotificationsView";
import { useFirstStoreOnboarding } from "./dashboard/useFirstStoreOnboarding";
import { ChariowApiKeyFlow } from "./dashboard/ChariowApiKeyFlow";
import { ChariowKeyNoticePopup } from "./dashboard/ChariowKeyNoticePopup";
import { TrialEndingPopup } from "./dashboard/TrialEndingPopup";

import { NavigationDataProvider, useNavigationData, useNavigationCache } from "./dashboard/NavigationDataCache";
import { DASHBOARD_ANALYTICS_REFRESH_MS, getDashboardAnalyticsUrl } from "@/lib/dashboard-analytics-periods";
import { isVendeoSubscriptionExpired, OPEN_SUBSCRIPTION_SECTION_EVENT, SUBSCRIPTION_EXPIRED_MODAL_EVENT } from "@/lib/subscription/ui";
import type { DashboardTourStep } from "./dashboard/tour-steps";
type DashboardAnalyticsResponse = { snapshot: AnalyticsData; rolling30Snapshot: AnalyticsData; periodSnapshot: AnalyticsData };
type StoredDashboardAnalyticsResponse = { storeId: string; data: DashboardAnalyticsResponse };
const ACTIVE_SECTION_STORAGE_KEY = "vendeo_dashboard_active_section";
// Compte auquel appartient la section mémorisée : évite d'atterrir dans « Paramètres »
// après s'être connecté avec un autre compte dans le même onglet.
const ACTIVE_SECTION_OWNER_STORAGE_KEY = "vendeo_dashboard_active_section_user";
// Dernière boutique choisie dans le sélecteur : conservée dans localStorage (et non
// sessionStorage) pour survivre à la fermeture de l'appli, quel que soit l'ordre
// dans lequel les boutiques ont été connectées.
const SELECTED_STORE_STORAGE_KEY = "vendeo_selected_store_id";
const STUDIO_HOME_ONBOARDING_STORAGE_KEY = "vendeo_studio_home_onboarding_dismissed_v1";
const DEFAULT_DASHBOARD_SECTION = "Vue d'ensemble";
const PERSISTED_DASHBOARD_SECTIONS = new Set([
  DEFAULT_DASHBOARD_SECTION,
  "Vendeo AI",
  "Studio",
  "Pub",
  "Performance publicitaire",
  "Comptes publicitaires",
  "Radar marché",
  "Mes boutiques",
  "Rapports",
  "Abonnement",
  "Paramètres",
  "Suggestions et notes",
  "Notifications",
]);

function getInitialDashboardSection() {
  if (typeof window === "undefined") return DEFAULT_DASHBOARD_SECTION;
  try {
    const savedSection = window.sessionStorage.getItem(ACTIVE_SECTION_STORAGE_KEY);
    return savedSection && PERSISTED_DASHBOARD_SECTIONS.has(savedSection) ? savedSection : DEFAULT_DASHBOARD_SECTION;
  } catch {
    return DEFAULT_DASHBOARD_SECTION;
  }
}

function clearSavedDashboardSection() {
  try {
    window.sessionStorage.removeItem(ACTIVE_SECTION_STORAGE_KEY);
    window.sessionStorage.removeItem(ACTIVE_SECTION_OWNER_STORAGE_KEY);
  } catch {
    // Le stockage peut être indisponible.
  }
}

/** Vrai si la section mémorisée appartient à un autre compte que `userId`. */
function savedSectionBelongsToAnotherUser(userId: string): boolean {
  try {
    const owner = window.sessionStorage.getItem(ACTIVE_SECTION_OWNER_STORAGE_KEY);
    if (owner !== userId) window.sessionStorage.setItem(ACTIVE_SECTION_OWNER_STORAGE_KEY, userId);
    if (owner && owner !== userId) return true;
  } catch {
    // Le stockage peut être indisponible.
  }
  return false;
}

function readSavedStoreId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SELECTED_STORE_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function Dashboard() {
  const [identity, setIdentity] = useState("current-session");
  useEffect(() => {
    const auth = createClient().auth;
    let knownUser: string | null | undefined;
    const result = auth.onAuthStateChange?.((_event, session) => {
      const nextUser = session?.user?.id ?? null;
      if (knownUser !== undefined && knownUser !== nextUser) {
        clearUsageSessionStorage();
        clearSavedDashboardSection();
        setIdentity(nextUser ?? "signed-out");
      }
      knownUser = nextUser;
    });
    return () => result?.data.subscription.unsubscribe();
  }, []);
  return <NavigationDataProvider key={identity}><DashboardWorkspace /><ReferralBonusPopup /></NavigationDataProvider>;
}

function DashboardWorkspace() {
  const navigationCache = useNavigationCache();
  const { t, locale } = useI18n();
  const w = (key: string) => t(`workspaceExtra.${key}`);
  const [active, setActive] = useState(getInitialDashboardSection);
  const [studioHomeOnboardingOpen, setStudioHomeOnboardingOpen] = useState(false);
  const [studioHomeLaunchMode, setStudioHomeLaunchMode] = useState<StudioCreationMode | null>(null);
  const [studioCreditRechargeRequest, setStudioCreditRechargeRequest] = useState(0);
  const clearStudioCreditRechargeRequest = useCallback(() => setStudioCreditRechargeRequest(0), []);
  const initialSectionRef = useRef(active);
  const mobileNavVisible = useMobileNavVisibility(active);
  // Suivi anonyme du temps passé par section (alimente l'onglet « Usage de l'app » de la console admin).
  useUsageTracking(active);
  const [moreOpen, setMoreOpen] = useState(false);
  const [dismissedFeatureCards, setDismissedFeatureCards] = useState<Set<string>>(() => new Set());
  const [guideMenuTarget, setGuideMenuTarget] = useState<string | null>(null);
  const [guideAssistantHighlight, setGuideAssistantHighlight] = useState(false);
  useEffect(() => {
    if (!moreOpen) return;
    if (document.querySelector(".vendeo-tour-layer")) return;
    const menu = document.querySelector<HTMLElement>(".mobile-more-menu");
    const items = Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    items[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMoreOpen(false);
        document.querySelector<HTMLButtonElement>(".mobile-more-trigger")?.focus();
        return;
      }
      if (!menu?.contains(document.activeElement) || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);
  const [settingsFocus, setSettingsFocus] = useState<"index" | "appearance" | "accounts" | "referral">("index");
  const [settingsNavigationVersion, setSettingsNavigationVersion] = useState(0);
  function openSettingsIndex() {
    setSettingsFocus("index");
    setSettingsNavigationVersion((version) => version + 1);
    setMoreOpen(false);
    setGuideMenuTarget(null);
    setActive("Paramètres");
  }
  function backToAccountSettings() {
    setSettingsFocus("accounts");
    setActive("Paramètres");
  }
  function mobileMoreItemClass(section: string) {
    return [active === section ? "active" : "", guideMenuTarget === section ? "guide-highlight" : ""].filter(Boolean).join(" ");
  }
  // Se souvient de la section affichée juste avant d'ouvrir "Vendeo AI", pour que
  // le bouton retour de la section IA ramène exactement là d'où l'utilisateur vient
  // (au lieu de toujours revenir à la Vue d'ensemble).
  const [previousSection, setPreviousSection] = useState("Vue d'ensemble");
  const activeSectionRef = useRef(active);
  useEffect(() => {
    if (activeSectionRef.current !== "Vendeo AI") {
      setPreviousSection(activeSectionRef.current);
    }
    activeSectionRef.current = active;
  }, [active]);

  // Bouton retour Android / geste retour navigateur : sans ceci, le retour
  // système quitte directement l'appli au lieu de revenir à la section
  // précédente. On pousse une entrée d'historique à chaque changement de
  // section déclenché dans l'app, et on écoute "popstate" pour ramener
  // "active" à l'état précédent au lieu de laisser le navigateur naviguer.
  const isPopStateNav = useRef(false);
  useEffect(() => {
    function handlePopState(event: PopStateEvent) {
      isPopStateNav.current = true;
      const requestedSection = event.state?.vendeoView;
      setActive(typeof requestedSection === "string" && PERSISTED_DASHBOARD_SECTIONS.has(requestedSection) ? requestedSection : DEFAULT_DASHBOARD_SECTION);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);
  useEffect(() => {
    if (isPopStateNav.current) {
      isPopStateNav.current = false;
      return;
    }
    window.history.pushState({ vendeoView: active }, "", window.location.href);
  }, [active]);
  useEffect(() => {
    try {
      window.sessionStorage.setItem(ACTIVE_SECTION_STORAGE_KEY, active);
    } catch {
      // Le stockage peut être indisponible en navigation privée ou si le quota est plein.
    }
  }, [active]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [active]);

  const searchParams = useSearchParams();
  useEffect(() => {
    const updateNetworkStatus = () => setIsOffline(!navigator.onLine);
    updateNetworkStatus();
    window.addEventListener("online", updateNetworkStatus);
    window.addEventListener("offline", updateNetworkStatus);
    return () => {
      window.removeEventListener("online", updateNetworkStatus);
      window.removeEventListener("offline", updateNetworkStatus);
    };
  }, []);
  const [stores, setStores] = useState<StoreData[]>([]);
  const [showChariowConnectionGate, setShowChariowConnectionGate] = useState(false);
  const [chariowApiKeyFlowOpen, setChariowApiKeyFlowOpen] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  // Boutique réellement utilisée pour l'onglet "Pub" et le lancement d'une campagne : celle choisie
  // dans le sélecteur (si elle existe encore), sinon la première. Avant, on prenait toujours stores[0].
  const activeStoreId = (selectedStoreId && stores.some((store) => store.id === selectedStoreId) ? selectedStoreId : stores[0]?.id) ?? null;
  const [subscription, setSubscription] = useState<SubscriptionData | null>(null);
  const [subscriptionLoaded, setSubscriptionLoaded] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [storesLoadFailed, setStoresLoadFailed] = useState(false);
  // Vrai tant que l'abonnement et les données de la boutique (analytics) n'ont pas fini de charger :
  // la Vue d'ensemble affiche alors des skeletons au lieu de zéros / textes provisoires.
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [analyticsStoreId, setAnalyticsStoreId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [analytics, setAnalytics] = useState<AnalyticsData>(null);
  const [lastAnalyticsResponse, setLastAnalyticsResponse] = useState<StoredDashboardAnalyticsResponse | null>(null);
  // null tant que le nom n'est pas connu : la salutation reste en skeleton (pas de « Bonjour créateur » provisoire).
  const [userName, setUserName] = useState<string | null>(null);
  const [notificationUserId, setNotificationUserId] = useState<string | null>(null);
  const [experienceLevel, setExperienceLevel] = useState<string>("experienced");
  const [trainingNextSection, setTrainingNextSection] = useState<string | null>(null);
  const [loginTrainingDismissed, setLoginTrainingDismissed] = useState(false);

  const refreshStoresAfterConnection = useCallback(async () => {
    try {
      const response = await fetch("/api/stores", { cache: "no-store" });
      if (!response.ok) throw new Error("stores request failed");
      const result = await response.json();
      const nextStores = Array.isArray(result?.stores) ? result.stores : [];
      setStores(nextStores);
      setShowChariowConnectionGate(result?.show_chariow_connection_gate === true);
      setStoresLoadFailed(false);
      const connected = nextStores.find((store: StoreData) => store.platform === "chariow" && store.connection_status === "connected" && store.has_api_key)
        ?? nextStores.find((store: StoreData) => store.platform === "shopify" && store.connection_status === "connected");
      setSelectedStoreId(connected?.id ?? nextStores[0]?.id ?? null);
    } catch {
      setStoresLoadFailed(true);
    }
  }, []);

  const userFirstName = userName ? (userName.trim().split(/\s+/)[0] || "créateur") : null;
  const {
    reportRecommendation,
  } = usePerformanceRecommendationBadges({ userId: notificationUserId, storeId: activeStoreId, activeSection: active });
  const reportCampaignRecommendation = useCallback((storeId: string, signature: string | null) => {
    reportRecommendation("campaign", storeId, signature);
  }, [reportRecommendation]);
  // Plus de quota de messages IA : l'accès est illimité tant que l'essai de
  // 5 jours ou l'abonnement Vendeo est actif.
  const isActivePlan = subscription?.status === "active" && subscription?.trial_active === false;
  const subscriptionExpired = isVendeoSubscriptionExpired(subscription);
  function showExpiredSubscriptionModal() {
    window.dispatchEvent(new Event(SUBSCRIPTION_EXPIRED_MODAL_EVENT));
  }
  function navigateToSection(section: string) {
    if (section === "Parrainage") {
      setSettingsFocus("referral");
      setSettingsNavigationVersion((version) => version + 1);
      setMoreOpen(false);
      setGuideMenuTarget(null);
      setActive("Paramètres");
      return;
    }
    setActive(section);
  }
  function dismissStudioHomeOnboarding() {
    try { window.localStorage.setItem(STUDIO_HOME_ONBOARDING_STORAGE_KEY, "dismissed"); } catch { /* Local storage may be unavailable. */ }
    setStudioHomeOnboardingOpen(false);
  }
  function selectStudioHomeMode(mode: StudioCreationMode) {
    dismissStudioHomeOnboarding();
    setStudioHomeLaunchMode(mode);
    navigateToSection("Studio");
  }
  function clearStudioHomeLaunchMode() {
    setStudioHomeLaunchMode(null);
  }
  function dismissFeatureCard(cardId: string) {
    setDismissedFeatureCards((current) => new Set(current).add(cardId));
  }
  function navigateFromAssistant(section: ChatNavigationSection) {
    if (section === "Paramètres") { openSettingsIndex(); return; }
    if (section === "Comptes publicitaires") setSettingsFocus("accounts");
    setMoreOpen(false);
    setGuideMenuTarget(null);
    navigateToSection(section);
  }
  useEffect(() => {
    const openSubscription = () => {
      setMoreOpen(false);
      setGuideMenuTarget(null);
      setActive("Abonnement");
    };
    window.addEventListener(OPEN_SUBSCRIPTION_SECTION_EVENT, openSubscription);
    return () => window.removeEventListener(OPEN_SUBSCRIPTION_SECTION_EVENT, openSubscription);
  }, []);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [campaignModeOpen, setCampaignModeOpen] = useState(false);
  const [variantPackOpen, setVariantPackOpen] = useState(false);
  // Produit choisi via le bouton « Promouvoir » du catalogue : le formulaire de pub saute alors l'étape « Produit ».
  const [wizardProduct, setWizardProduct] = useState<ProductData | null>(null);
  const [wizardDuplicateCampaign, setWizardDuplicateCampaign] = useState<EditableCampaign | null>(null);
  const [campaignsVersion, setCampaignsVersion] = useState(0);
  const [overviewPeriodDays, setOverviewPeriodDays] = useState(30);
  // Le formulaire de création de pub (LaunchAdWizard) vit ici, au niveau de l'appli,
  // pour que le bouton "Lancer une pub" de l'accueil ET celui de l'onglet "Pub"
  // ouvrent directement le même formulaire, au lieu que celui de "Pub" se contente
  // de changer d'onglet en laissant l'utilisateur cliquer une seconde fois.
  function changeStore(id: string | null) {
    setWizardOpen(false);
    setWizardProduct(null);
    setWizardDuplicateCampaign(null);
    setSelectedStoreId(id);
  }
  function launchAd() {
    if (subscriptionExpired) {
      showExpiredSubscriptionModal();
      return;
    }
    if (!activeStoreId) {
      setActive("Mes boutiques");
      return;
    }
    setCampaignModeOpen(true);
  }
  function startSimpleCampaign() {
    setCampaignModeOpen(false);
    setWizardProduct(null);
    setWizardDuplicateCampaign(null);
    setWizardOpen(true);
  }
  function startVariantPack() {
    setCampaignModeOpen(false);
    setVariantPackOpen(true);
  }
  function resumeVariantPack() {
    startVariantPack();
  }

  // Bouton « Promouvoir » d'un produit du catalogue : on ouvre le même formulaire, produit déjà choisi.
  function promoteProduct(product: ProductData) {
    if (subscriptionExpired) {
      showExpiredSubscriptionModal();
      return;
    }
    if (!activeStoreId) {
      setActive("Mes boutiques");
      return;
    }
    setWizardDuplicateCampaign(null);
    setWizardProduct(product);
    setWizardOpen(true);
  }

  function applyRecommendedCampaign(campaign: EditableCampaign) {
    if (subscriptionExpired) {
      showExpiredSubscriptionModal();
      return;
    }
    if (!activeStoreId) {
      setActive("Mes boutiques");
      return;
    }
    setWizardProduct(null);
    setWizardDuplicateCampaign(campaign);
    setWizardOpen(true);
  }


  async function signOut() {
    try { window.localStorage.removeItem(STORE_ONBOARDING_STORAGE_KEY); } catch { /* Local storage may be unavailable. */ }
    clearSavedDashboardSection();
    try {
      const cache = await caches.open("vendeo-shell-v3");
      await cache.delete("/dashboard");
    } catch {
      // Le cache hors ligne peut être indisponible dans certains navigateurs.
    }
    try {
      await disablePushSubscription();
    } catch {
      console.warn("Push subscription cleanup failed during sign out.");
    }
    // Supabase defaults to global logout, which also revokes other devices.
    await createClient().auth.signOut({ scope: "local" });
    window.location.href = "/";
  }

  useEffect(() => {
    const s = searchParams.get("chariow");
    if (s === "connected") {
      setActive(DEFAULT_DASHBOARD_SECTION);
    } else if (s && ["failed", "expired", "revoked", "pending"].includes(s)) {
      setActive("Mes boutiques");
    }
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    let storeRequestInFlight = false;
    const client = createClient();
    client.auth.getUser().then(({ data }) => {
      if (cancelled) return;
      const userId = data.user?.id;
      if (userId && savedSectionBelongsToAnotherUser(userId)) {
        try { window.sessionStorage.removeItem(ACTIVE_SECTION_STORAGE_KEY); } catch { /* indisponible */ }
        // Ne remplace la section que si la personne n'a pas déjà navigué.
        setActive(current => current === initialSectionRef.current ? DEFAULT_DASHBOARD_SECTION : current);
      }
      setNotificationUserId(data.user?.id ?? null);
      const metadata = data.user?.user_metadata as { full_name?: string; name?: string; first_name?: string; experience_level?: string } | undefined;
      setExperienceLevel(["beginner", "some_experience", "experienced", "expert"].includes(metadata?.experience_level ?? "") ? metadata?.experience_level ?? "experienced" : "experienced");
      const name = metadata?.full_name ?? metadata?.name ?? metadata?.first_name ?? data.user?.email?.split("@")[0];
      setUserName(name || "créateur");
    }).catch(() => {
      if (!cancelled) setUserName(t("sweep3.text116"));
    });

    async function refreshStores() {
      if (storeRequestInFlight) return;
      storeRequestInFlight = true;
      try {
        const storeResponse = await fetch("/api/stores", { cache: "no-store" });
        if (!storeResponse.ok) throw new Error("stores request failed");
        const storeResult = await storeResponse.json();
        if (cancelled) return;
        const nextStores = Array.isArray(storeResult?.stores) ? storeResult.stores : [];
        setStores(nextStores);
        setShowChariowConnectionGate(storeResult?.show_chariow_connection_gate === true);
        setStoresLoadFailed(false);

        // Si la boutique mémorisée n'existe plus (supprimée, déconnectée), on se rabat sur la première.
        const preferredStoreId = readSavedStoreId();
        const nextSelected = preferredStoreId && nextStores.some((store: StoreData) => store.id === preferredStoreId && store.connection_status === "connected")
          ? preferredStoreId
          : nextStores.find((store: StoreData) => store.platform === "chariow" && store.connection_status === "connected")?.id ?? nextStores[0]?.id ?? null;
        setSelectedStoreId(nextSelected);
      } catch {
        if (cancelled) return;
        // An empty array is a valid successful response only. Keep the store
        // gate closed when the request itself failed, especially offline.
        setStoresLoadFailed(true);
      } finally {
        storeRequestInFlight = false;
      }
    }

    const refreshStoresOnReturn = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void refreshStores();
    };
    window.addEventListener("focus", refreshStoresOnReturn);
    document.addEventListener("visibilitychange", refreshStoresOnReturn);

    async function loadDashboard() {
      // Boutiques et abonnement sont indépendants : on lance les deux requêtes en même temps
      // au lieu de les enchaîner (le squelette restait affiché pendant les deux allers-retours).
      const loadSubscription = async () => {
        try {
          const subscriptionResponse = await fetch("/api/subscription", { cache: "no-store" });
          const subscriptionResult = subscriptionResponse.ok ? await subscriptionResponse.json() : { subscription: null };
          if (cancelled) return;
          setSubscription(subscriptionResult.subscription ?? null);
          setSubscriptionLoaded(subscriptionResponse.ok);
        } catch {
          // Subscription is independent from the store connection gate.
        }
      };
      await Promise.all([refreshStores(), loadSubscription()]);
      if (!cancelled) setLoadingData(false);
    }

    loadDashboard().catch(() => {
      if (!cancelled) {
        setLoadingData(false);
        setOverviewLoading(false);
        setStoresLoadFailed(true);
      }
    });
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshStoresOnReturn);
      document.removeEventListener("visibilitychange", refreshStoresOnReturn);
    };
  }, []);

  // Mémorise le choix de boutique à chaque changement, pour le retrouver à la réouverture de l'appli.
  useEffect(() => {
    if (!selectedStoreId) return;
    try {
      window.localStorage.setItem(SELECTED_STORE_STORAGE_KEY, selectedStoreId);
    } catch {
      // Le stockage peut être indisponible en navigation privée ou si le quota est plein.
    }
  }, [selectedStoreId]);

  const analyticsUrl = activeStoreId ? getDashboardAnalyticsUrl(activeStoreId, overviewPeriodDays) : null;
  const analyticsReading = useNavigationData<DashboardAnalyticsResponse>(analyticsUrl, {
    freshMs: DASHBOARD_ANALYTICS_REFRESH_MS,
    refreshIntervalMs: DASHBOARD_ANALYTICS_REFRESH_MS,
    visibleOnly: true,
    refreshOnVisibilityReturn: true,
    completionAnchoredRefresh: true,
  });
  const dashboardAnalyticsData = analyticsReading.data
    ?? (lastAnalyticsResponse?.storeId === activeStoreId ? lastAnalyticsResponse.data : undefined);
  useEffect(() => {
    if (!activeStoreId || !analyticsReading.data) return;
    setLastAnalyticsResponse((previous) => previous?.storeId === activeStoreId && previous.data === analyticsReading.data
      ? previous
      : { storeId: activeStoreId, data: analyticsReading.data! });
  }, [activeStoreId, analyticsReading.data]);
  useEffect(() => {
    if (!activeStoreId) {
      setAnalytics(null);
      setAnalyticsStoreId(null);
      setOverviewLoading(false);
      return;
    }
    if (analyticsReading.loading) {
      setOverviewLoading(lastAnalyticsResponse?.storeId !== activeStoreId && analyticsStoreId !== activeStoreId);
      return;
    }
    const nextAnalytics = dashboardAnalyticsData?.snapshot ?? null;
    setAnalytics(nextAnalytics);
    setAnalyticsStoreId(activeStoreId);
    setOverviewLoading(false);
  }, [activeStoreId, analyticsReading.loading, analyticsStoreId, dashboardAnalyticsData, lastAnalyticsResponse?.storeId]);

  // The identity check hides previous-store figures in the very first render,
  // before the effect has had a chance to set its loading flag.
  const storeDataLoading = overviewLoading || analyticsStoreId !== activeStoreId;
  const snapshotView = ["Vue d'ensemble", "Rapports", "Studio"].includes(active);
  const needsStoreConnection = showChariowConnectionGate && shouldShowStoreConnectionGate({ stores, loading: loadingData, loadFailed: storesLoadFailed, offline: isOffline, subscriptionExpired });
  const dashboardDataUnavailable = !loadingData && storesLoadFailed;

  useEffect(() => {
    if (loadingData || !hasConnectedCommerceStore(stores)) return;
    try { window.localStorage.removeItem(STORE_ONBOARDING_STORAGE_KEY); } catch { /* Local storage may be unavailable. */ }
  }, [loadingData, stores]);

  const onboarding = useFirstStoreOnboarding({ userId: notificationUserId, stores, loading: loadingData, connected: !subscriptionExpired && !needsStoreConnection && !loadingData });
  const onboardingOpen = onboarding.stage !== "closed" && !needsStoreConnection && !loadingData && !subscriptionExpired;
  const beginnerProfile = experienceLevel === "beginner" || experienceLevel === "some_experience";
  const recurringTrainingWelcome = shouldShowRecurringTrainingWelcome({
    ready: onboarding.ready && subscriptionLoaded && !loadingData,
    stage: onboarding.stage,
    experienceLevel,
    connectedStore: !needsStoreConnection && hasConnectedCommerceStore(stores),
    subscription,
    dismissed: loginTrainingDismissed,
  });
  const trainingWelcomeOpen = (onboardingOpen && onboarding.stage === "training" && !hasActivePaidTrainingSubscription(subscription)) || recurringTrainingWelcome;
  useEffect(() => {
    if (active !== DEFAULT_DASHBOARD_SECTION || loadingData || needsStoreConnection || onboardingOpen || trainingWelcomeOpen || subscriptionExpired || dashboardDataUnavailable) {
      setStudioHomeOnboardingOpen(false);
      return;
    }
    try {
      if (window.localStorage.getItem(STUDIO_HOME_ONBOARDING_STORAGE_KEY) === "dismissed") return;
    } catch { /* Local storage may be unavailable. */ }
    setStudioHomeOnboardingOpen(true);
  }, [active, loadingData, needsStoreConnection, onboardingOpen, trainingWelcomeOpen, subscriptionExpired, dashboardDataUnavailable]);
  function openTrainingMessage(nextSection: string | null = null) {
    setTrainingNextSection(nextSection);
    onboarding.showTraining();
  }
  function closeTrainingMessage() {
    const nextSection = trainingNextSection;
    setTrainingNextSection(null);
    setLoginTrainingDismissed(true);
    onboarding.dismiss();
    if (nextSection) setActive(nextSection);
  }
  function closeLoginTrainingMessage() {
    setLoginTrainingDismissed(true);
  }
  const handleTourStepChange = useCallback((step: DashboardTourStep | null) => {
    if (!step) {
      setMoreOpen(false);
      setGuideMenuTarget(null);
      setGuideAssistantHighlight(false);
      return;
    }
    setGuideAssistantHighlight(step.id === "assistant");
    if (step.activeSection) setActive(step.activeSection);
    if (step.settingsFocus) {
      setSettingsFocus(step.settingsFocus);
      setSettingsNavigationVersion((version) => version + 1);
    }
    setMoreOpen(Boolean(step.openMobileMenu));
    setGuideMenuTarget(step.openMobileMenu ? step.menuTarget ?? null : null);
  }, []);
  function replayGuide() { setActive(DEFAULT_DASHBOARD_SECTION); setMoreOpen(false); setGuideMenuTarget(null); onboarding.replay(); }
  return (
    <>
    {notificationUserId && !needsStoreConnection && !loadingData && !onboardingOpen && <SaleCelebration key={notificationUserId} userId={notificationUserId} />}
    <main className={`app-shell dashboard-platform${active === "Vendeo AI" ? " dashboard-assistant-active" : ""}${isOffline ? " dashboard-is-offline" : ""}`}>
      <div className="dashboard-workspace" inert={needsStoreConnection || onboardingOpen ? true : undefined} aria-hidden={needsStoreConnection || onboardingOpen ? true : undefined}>
      {isOffline ? <div role="status" aria-live="polite" className="offline-notice">{w("offline")}</div> : null}
        <header className="app-header">
          <Link href="/" className="brand">
            <Image className="brand-logo" src="/vendeo-logo.webp" alt="Vendeo" width={150} height={40} unoptimized />
          </Link>
          <div className="dashboard-header-context"><span>{w("workspace")}</span><span aria-hidden="true">/</span><strong>{active === "Vue d'ensemble" ? w("preview") : locale === "en" ? ({"Radar marché":"Market radar","Performance publicitaire":"Recommendations","Mes boutiques":"My stores","Paramètres":"Settings","Comptes publicitaires":"Ad accounts","Rapports":"Reports","Abonnement":"Subscription","Suggestions et notes":"Suggestions and feedback"}[active] ?? active) : active === "Performance publicitaire" ? "Recommandation" : active}</strong></div>
          <DashboardHeaderNavigation active={active} onChange={(section) => section === "Paramètres" ? openSettingsIndex() : navigateToSection(section)} />
          <div className="app-user">
            <NotificationCenter onOpen={() => navigateToSection("Notifications")} userId={notificationUserId} />
             <button type="button" data-onboarding="mobile-more-trigger" className={`mobile-more-trigger ${moreOpen || ["Rapports", "Performance publicitaire", "Paramètres"].includes(active) ? "active" : ""}`} aria-label={w("moreOptions")} aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
            </button>
            <button type="button" className="vendeo-guide-replay" onClick={replayGuide} aria-label={locale === "en" ? "Replay the workspace guide" : "Revoir le guide de mon espace"}>{locale === "en" ? "Guide" : "Guide"}</button>
            <button type="button" className="dashboard-profile" onClick={() => setActive("Paramètres")} aria-label={w("profile")} title={w("profile")}><span className="dashboard-avatar">{userFirstName?.slice(0, 2).toUpperCase() || "V"}</span></button>
            <button type="button" className="desktop-signout" onClick={signOut} aria-label={w("signOut")} title={w("signOut")}><LogOut size={15} /></button>
          </div>
        </header>
      <div className={`app-layout${active === "Vendeo AI" ? " app-layout-flush" : ""}${isOffline ? " app-layout-offline" : ""}`}>
        <aside className="sidebar">
          <div className="dashboard-sidebar-store" data-onboarding="store">
            <DashboardStoreSelector stores={stores} selectedStoreId={activeStoreId} onChange={changeStore} loading={loadingData} />
          </div>
          <DashboardPrimaryNavigation active={active} onChange={navigateToSection} />
          <button type="button" className="dashboard-plan-status" onClick={() => setActive("Abonnement")}>
            <span className="dashboard-plan-dot" aria-hidden="true" />
            <span><strong>{isActivePlan ? w("planActive") : subscription?.status === "past_due" ? w("planExpired") : subscription?.trial_active === true ? w("freeTrial") : (locale === "en" ? "No active subscription" : "Aucun abonnement actif")}</strong><small>{isActivePlan ? w("managePlan") : w("viewPlan")}</small></span>
            <CreditCard size={16} aria-hidden="true" />
          </button>
        </aside>
        <section className={`app-main${active === "Vendeo AI" ? " chat-page" : ""}${active === "Performance publicitaire" ? " app-performance-main" : ""}`}>
          {loadingData ? (
            <DashboardSkeleton />
          ) : dashboardDataUnavailable ? (
            <section className="app-card dashboard-data-unavailable" role="status" aria-live="polite">
              <span className="dashboard-data-unavailable-icon" aria-hidden="true"><WifiOff size={24} /></span>
              <div className="dashboard-data-unavailable-copy">
                <span className="eyebrow">Vendeo · {locale === "en" ? "Connection" : "Connexion"}</span>
                <h2>{locale === "en" ? "Your workspace couldn't load" : "Ton espace n’a pas pu se charger"}</h2>
                <p>{w("networkUnavailableDetails")}</p>
                <button type="button" className="btn-primary" onClick={() => window.location.reload()}>{w("retry")}</button>
              </div>
            </section>
          ) : snapshotView && storeDataLoading ? (
            <DashboardSkeleton />
          ) : active === "Paramètres" ? (
            <MobileSettingsView key={`${settingsFocus}-${settingsNavigationVersion}`} onNavigate={navigateToSection} onSignOut={signOut} plan={(subscription?.plan ?? "starter") as PlanId} focus={settingsFocus === "index" ? undefined : settingsFocus} />
          ) : active === "Vendeo AI" ? (
            <ChatView
              onGoToSubscription={() => setActive("Abonnement")}
              onNavigateSection={navigateFromAssistant}
              onUsageChange={(patch) =>
                setSubscription((prev) => (prev ? { ...prev, ...patch } : prev))
              }
              onBack={() => setActive(previousSection)}
            />
          ) : active === "Studio" ? (
            <StudioView products={analytics?.products ?? []} creditRechargeRequest={studioCreditRechargeRequest} onCreditRechargeRequestHandled={clearStudioCreditRechargeRequest} initialHomeMode={studioHomeLaunchMode} onHomeModeHandled={clearStudioHomeLaunchMode} />
          ) : active === "Performance publicitaire" ? (
            <AdPerformanceView key={activeStoreId ?? "no-store"} storeId={activeStoreId} onApplyCampaign={applyRecommendedCampaign} onRecommendationChange={reportCampaignRecommendation} products={analytics?.products ?? []} locale={locale} />
          ) : active === "Pub" ? (
             <AdsView key={activeStoreId} plan={(subscription?.plan ?? "starter") as PlanId} onGoToAI={() => navigateToSection("Vendeo AI")} onGoToAccounts={() => navigateToSection("Comptes publicitaires")} onLaunchAd={launchAd} onCampaignsChanged={() => setCampaignsVersion((version) => version + 1)} storeId={activeStoreId} campaignsVersion={campaignsVersion} />
           ) : active === "Comptes publicitaires" ? (
            <MobileSettingsView onNavigate={navigateToSection} onSignOut={signOut} plan={(subscription?.plan ?? "starter") as PlanId} focus="channels" />
          ) : active === "Radar marché" ? (
             <MarketRadarView
               userId={notificationUserId}
               onGoToAI={(prompt) => { sessionStorage.setItem(SESSION_STORAGE_PROMPT_KEY, prompt); navigateToSection("Vendeo AI"); }}
               onRequestRecharge={() => { setStudioCreditRechargeRequest((request) => request + 1); navigateToSection("Studio"); }}
             />
           ) : active === "Mes boutiques" ? (
            <StoresView stores={stores} subscription={subscription} onStoresChange={setStores} onBackToSettings={backToAccountSettings} />
          ) : active === "Abonnement" ? (
            <SubscriptionView subscription={subscription} onBackToSettings={backToAccountSettings} />
          ) : active === "Rapports" ? (
            <Reports stores={stores} analytics={analytics} selectedStoreId={selectedStoreId} />
          ) : active === "Suggestions et notes" ? (
            <MobileSettingsView onNavigate={navigateToSection} onSignOut={signOut} plan={(subscription?.plan ?? "starter") as PlanId} focus="feedback" />
          ) : active === "Notifications" ? (
            <NotificationsView onBack={() => setActive(previousSection)} userId={notificationUserId} experienceLevel={experienceLevel} subscription={subscription} />
          ) : (
            <>
            <OverviewHome
              key={activeStoreId}
              stores={stores}
              subscription={subscription}
              analytics={analytics}
              rolling30Analytics={dashboardAnalyticsData?.rolling30Snapshot ?? null}
              selectedPeriodAnalytics={dashboardAnalyticsData?.periodSnapshot ?? null}
              selectedPeriodLoading={analyticsReading.loading && overviewPeriodDays !== 30}
              userFirstName={userFirstName}
              experienceLevel={experienceLevel}
              plan={(subscription?.plan ?? "starter") as PlanId}
              selectedStoreId={selectedStoreId}
              onLaunchAd={launchAd}
              onPromoteProduct={promoteProduct}
              campaignsVersion={campaignsVersion}
              selectedPeriodDays={overviewPeriodDays}
              onPeriodDaysChange={setOverviewPeriodDays}
              onNavigate={navigateToSection}
              dismissedFeatureCards={dismissedFeatureCards}
              onDismissFeatureCard={dismissFeatureCard}
              loading={storeDataLoading}
              storeSelector={<div className="dashboard-overview-mobile-store" data-onboarding="store"><DashboardStoreSelector mobile stores={stores} selectedStoreId={activeStoreId} onChange={changeStore} loading={loadingData} /></div>}
            />
            </>
          )}
         </section>
         {campaignModeOpen && activeStoreId ? <CampaignModeDialog onClose={() => setCampaignModeOpen(false)} onSimple={startSimpleCampaign} onPack={startVariantPack} onResume={resumeVariantPack} /> : null}
         {variantPackOpen && activeStoreId ? <VariantPackWizard storeId={activeStoreId} onClose={() => setVariantPackOpen(false)} onLaunched={() => { navigationCache.invalidate(); setCampaignsVersion((v) => v + 1); }} /> : null}
         {wizardOpen && activeStoreId ? (
           <LaunchAdWizard
             key={`${activeStoreId}:${wizardProduct?.id ?? ""}:${wizardDuplicateCampaign?.id ?? ""}`}
             storeId={activeStoreId}
             initialProduct={wizardProduct}
             duplicateCampaign={wizardDuplicateCampaign ?? undefined}
             launchImmediately={Boolean(wizardDuplicateCampaign)}
             plan={(subscription?.plan ?? "starter") as PlanId}
             onClose={() => { setWizardOpen(false); setWizardProduct(null); setWizardDuplicateCampaign(null); }}
             onLaunched={() => { navigationCache.invalidate(); setCampaignsVersion((v) => v + 1); }}
           />
         ) : null}
      </div>


        {active !== "Paramètres" ? (
         <>
          <nav className={`mobile-nav${active === "Mes boutiques" ? " mobile-nav-hidden-on-stores" : ""}${mobileNavVisible ? " mobile-nav-visible" : " mobile-nav-hidden"}`} aria-label={w("mobileNav")}>
            <button type="button" data-onboarding="Vue d'ensemble" aria-current={active === "Vue d'ensemble" ? "page" : undefined} className={`nav-btn ${active === "Vue d'ensemble" ? "active" : ""}`} onClick={() => setActive("Vue d'ensemble")}>
              <Grid2X2 size={24} strokeWidth={2} aria-hidden="true" />
              <span>{locale === "en" ? "Home" : "Accueil"}</span>
            </button>
            <button type="button" data-onboarding="Pub" aria-current={active === "Pub" ? "page" : undefined} className={`nav-btn ${active === "Pub" ? "active" : ""}`} onClick={() => navigateToSection("Pub")}>
              <Megaphone size={24} strokeWidth={2} aria-hidden="true" />
              <span>{locale === "en" ? "Ads" : "Pub"}</span>
            </button>
            <button type="button" data-onboarding="Vendeo AI" aria-label={locale === "en" ? "Assistant" : "Assistant"} title={locale === "en" ? "Assistant" : "Assistant"} aria-current={active === "Vendeo AI" ? "page" : undefined} className={`nav-btn nav-btn-assistant ${active === "Vendeo AI" ? "active" : ""}${guideAssistantHighlight ? " nav-btn-guide-highlight" : ""}`} onClick={() => navigateToSection("Vendeo AI")}>
              <Brain size={26} strokeWidth={2} aria-hidden="true" />
              <span>{locale === "en" ? "Assistant" : "Assistant"}</span>
            </button>
            <button type="button" data-onboarding="Studio" aria-current={active === "Studio" ? "page" : undefined} className={`nav-btn nav-btn-studio ${active === "Studio" ? "active" : ""}`} onClick={() => navigateToSection("Studio")}>
              <Palette size={24} strokeWidth={2} aria-hidden="true" />
              <span>{locale === "en" ? "Studio" : "Studio"}</span>
            </button>
            <button type="button" data-onboarding="Radar marché" aria-label={locale === "en" ? "Market radar" : "Radar marché"} title={locale === "en" ? "Market radar" : "Radar marché"} aria-current={active === "Radar marché" ? "page" : undefined} className={`nav-btn nav-btn-radar ${active === "Radar marché" ? "active" : ""}`} onClick={() => navigateToSection("Radar marché")}>
              <Lightbulb size={24} strokeWidth={2} aria-hidden="true" />
              <span>{locale === "en" ? "Market radar" : "Radar"}</span>
            </button>
          </nav>
         </>
        ) : null}
         {moreOpen ? (
          <>
            <button type="button" className="mobile-more-backdrop" aria-label={w("closeMenu")} onClick={() => setMoreOpen(false)} />
            <div className="mobile-more-menu" role="menu" aria-label={w("moreOptions")}>
              <span className="mobile-more-label">{w("myActivity")}</span>
              <span className="mobile-more-label">{w("analysis")}</span>
              <button type="button" role="menuitem" data-onboarding="mobile-menu:Performance publicitaire" aria-current={active === "Performance publicitaire" ? "page" : undefined} className={mobileMoreItemClass("Performance publicitaire")} onClick={() => { navigateToSection("Performance publicitaire"); setMoreOpen(false); }}><BarChart3 size={16} /> {t("nav.adPerformance")}</button>
              <button type="button" role="menuitem" data-onboarding="mobile-menu:Rapports" aria-current={active === "Rapports" ? "page" : undefined} className={mobileMoreItemClass("Rapports")} onClick={() => { setActive("Rapports"); setMoreOpen(false); }}><FileText size={16} /> {" "}{t("workspaceExtra.reports")}</button>
              <span className="mobile-more-label">{w("application")}</span>
              <button type="button" role="menuitem" data-onboarding="mobile-menu:Mes boutiques" aria-current={active === "Mes boutiques" ? "page" : undefined} className={mobileMoreItemClass("Mes boutiques")} onClick={() => { navigateToSection("Mes boutiques"); setMoreOpen(false); }}><Store size={16} /> {locale === "en" ? "My stores" : "Mes boutiques"}</button>
              <button type="button" role="menuitem" data-onboarding="mobile-menu:Paramètres" aria-current={active === "Paramètres" ? "page" : undefined} className={mobileMoreItemClass("Paramètres")} onClick={openSettingsIndex}><Settings size={16} /> {t("workspaceExtra.settings")}</button>
            </div>
          </>
        ) : null}
      </div>
    </main>
    <StudioHomeOnboarding
      open={studioHomeOnboardingOpen && active === DEFAULT_DASHBOARD_SECTION}
      locale={locale}
      onClose={dismissStudioHomeOnboarding}
      onSelectMode={selectStudioHomeMode}
    />
    {notificationUserId && !loadingData && <ChariowKeyNoticePopup key={notificationUserId} onConnect={() => setChariowApiKeyFlowOpen(true)} />}
    {chariowApiKeyFlowOpen && <ChariowApiKeyFlow
      storeId={stores.find((store) => store.platform === "chariow" && store.is_active && !store.has_api_key && ["pending", "failed", "expired", "revoked"].includes(store.connection_status ?? ""))?.id ?? null}
      onConnected={() => { setChariowApiKeyFlowOpen(false); void refreshStoresAfterConnection(); }}
      onCancel={() => setChariowApiKeyFlowOpen(false)}
    />}
    {subscriptionLoaded && !loadingData && !needsStoreConnection && !onboardingOpen && !trainingWelcomeOpen && <TrialEndingPopup subscription={subscription} onActivate={() => { setMoreOpen(false); setGuideMenuTarget(null); setActive("Abonnement"); }} />}
    {needsStoreConnection && <StoreConnectionGate stores={stores} failed={["failed", "expired", "revoked"].includes(searchParams.get("chariow") ?? "")} onSignOut={signOut} onConnectStart={onboarding.beginConnection} onStoreConnected={refreshStoresAfterConnection} />}
    {trainingWelcomeOpen ? <TrainingWelcome subscription={subscription} onDismiss={onboarding.stage === "training" ? closeTrainingMessage : closeLoginTrainingMessage} /> : null}
    {onboardingOpen && onboarding.stage !== "training" && !recurringTrainingWelcome && <FirstStoreWelcome stage={onboarding.stage as "welcome" | "tour"} subscription={subscription} onTryStudio={() => { if (beginnerProfile && !hasActivePaidTrainingSubscription(subscription)) openTrainingMessage("Studio"); else { handleTourStepChange(null); setActive("Studio"); setMoreOpen(false); setGuideMenuTarget(null); onboarding.dismiss(); } }} onDismiss={() => { handleTourStepChange(null); if (beginnerProfile && !hasActivePaidTrainingSubscription(subscription) && onboarding.stage === "welcome") openTrainingMessage(); else onboarding.dismiss(); }} onTourStepChange={handleTourStepChange} />}
    </>
  );
}
