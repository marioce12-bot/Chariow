// Configuration centralisée du forfait unique Vendeo.
// Vendeo coûte 2 000 XOF/mois, autorise jusqu'à 3 boutiques et inclut un essai
// de 5 jours pour les nouvelles inscriptions. Le Studio est facturé séparément en crédits.
// (sur le plan Vendeo standard). Toute logique de prix, de durée ou de
// limites doit passer par ce fichier plutôt que d'écrire des valeurs
// "en dur" dans les routes API ou les composants.
//
// Il n'y a plus de quota de messages IA : tant que l'essai de 5 jours ou
// l'abonnement est actif, l'usage de l'assistant IA est illimité (voir
// consume_message_quota côté base de données).

export const PLAN_CONFIG = {
  starter: {
    label: "Vendeo",
    amount: 2000,
    periodDays: 30,
    maxStores: 3,
    adPlatforms: ["facebook", "instagram", "tiktok", "whatsapp", "pinterest", "linkedin", "google"] as const,
  },
} as const;

export type PlanId = keyof typeof PLAN_CONFIG;
export type AdPlatform =
  | "facebook"
  | "instagram"
  | "tiktok"
  | "whatsapp"
  | "pinterest"
  | "linkedin"
  | "google";

export const PLAN_IDS = Object.keys(PLAN_CONFIG) as PlanId[];

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (PLAN_IDS as string[]).includes(value);
}

export function planAmount(plan: PlanId) {
  return PLAN_CONFIG[plan].amount;
}

export function planMaxStores(plan: PlanId) {
  return PLAN_CONFIG[plan].maxStores;
}

// Lit le plan actif de l'utilisateur et retourne le nombre de boutiques
// autorisées. Centralisé ici pour que /api/stores, /api/integrations/chariow/
// connect et /connect/check restent cohérents entre eux.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function resolveUserMaxStores(supabase: any, userId: string): Promise<number> {
  const { data } = await supabase.from("subscriptions").select("plan").eq("user_id", userId).maybeSingle();
  const plan = isPlanId(data?.plan) ? data.plan : "starter";
  return planMaxStores(plan);
}

// Le forfait unique inclut actuellement tous les réseaux pub : cette
// fonction est conservée pour l'UI de verrouillage par plateforme, au cas où
// un plan futur restreindrait certains réseaux.
export function isAdPlatformAllowed(plan: PlanId, platform: AdPlatform) {
  return (PLAN_CONFIG[plan].adPlatforms as readonly string[]).includes(platform);
}

// Calcule la date de fin de période d'un abonnement à partir d'aujourd'hui :
// exactement `periodDays` jours (30) après la date de paiement, quel que soit
// le jour du mois. La période ne doit jamais être alignée sur le mois calendaire.
export function computePeriodEnd(plan: PlanId, now: Date): string {
  const end = new Date(now.getTime() + PLAN_CONFIG[plan].periodDays * 24 * 60 * 60 * 1000);
  return end.toISOString().slice(0, 10);
}

type ExistingPeriod = { status?: string | null; trial_active?: boolean | null; current_period_start?: string | null; current_period_end?: string | null } | null | undefined;

// Période à enregistrer après un paiement d'abonnement confirmé.
// - Abonnement payant encore en cours (fin de période aujourd'hui ou plus tard) : le
//   renouvellement s'ajoute à la fin actuelle, l'utilisateur garde ses jours restants.
// - Sinon (essai, abonnement échu, aucun abonnement) : la période repart d'aujourd'hui.
// current_period_end est une date (AAAA-MM-JJ) valable jusqu'à la fin de ce jour.
export function computeRenewedPeriod(plan: PlanId, existing: ExistingPeriod, now: Date): { start: string; end: string; extended: boolean } {
  const today = now.toISOString().slice(0, 10);
  const currentEnd = typeof existing?.current_period_end === "string" ? existing.current_period_end.slice(0, 10) : "";
  const stillRunning = existing?.status === "active" && existing.trial_active === false && /^\d{4}-\d{2}-\d{2}$/.test(currentEnd) && currentEnd >= today;
  if (!stillRunning) return { start: today, end: computePeriodEnd(plan, now), extended: false };
  const end = new Date(`${currentEnd}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + PLAN_CONFIG[plan].periodDays);
  const currentStart = typeof existing?.current_period_start === "string" && existing.current_period_start ? existing.current_period_start.slice(0, 10) : today;
  return { start: currentStart, end: end.toISOString().slice(0, 10), extended: true };
}
