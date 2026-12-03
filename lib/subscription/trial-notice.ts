/** Une pop-up de rappel s'affiche quand il reste au plus ce nombre de jours d'essai. */
export const TRIAL_ENDING_THRESHOLD_DAYS = 2;

type TrialSubscription = { status?: string | null; trial_active?: boolean | null; trial_ends_at?: string | null } | null | undefined;

export type TrialNotice = { state: "ending" | "ended"; daysLeft: number; hoursLeft: number };

/**
 * Compte en période d'essai dont l'essai arrive à terme (ou est terminé) :
 * renvoie l'état à afficher, ou null si aucune pop-up ne doit apparaître
 * (abonné actif, essai encore loin de la fin, pas de date d'essai).
 */
export function getTrialNotice(subscription: TrialSubscription, now = new Date()): TrialNotice | null {
  if (!subscription?.trial_ends_at) return null;
  if (subscription.status === "active" && subscription.trial_active === false) return null;
  const endsAt = new Date(subscription.trial_ends_at).getTime();
  if (!Number.isFinite(endsAt)) return null;
  const remainingMs = endsAt - now.getTime();
  if (remainingMs <= 0) return { state: "ended", daysLeft: 0, hoursLeft: 0 };
  if (subscription.trial_active !== true) return null;
  if (remainingMs > TRIAL_ENDING_THRESHOLD_DAYS * 86_400_000) return null;
  return { state: "ending", daysLeft: Math.ceil(remainingMs / 86_400_000), hoursLeft: Math.max(1, Math.ceil(remainingMs / 3_600_000)) };
}
