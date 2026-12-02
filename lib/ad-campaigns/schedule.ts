/** Programmation du lancement et diffusion continue (Meta). */

/** Délai minimal entre maintenant et un lancement programmé : évite un début « dans le passé » au moment de l’envoi à Meta. */
export const MIN_SCHEDULE_LEAD_MINUTES = 10;
/** Un lancement programmé ne peut pas être plus lointain que ce délai. */
export const MAX_SCHEDULE_DAYS = 90;

const MINUTE = 60_000;
const DAY = 86_400_000;

export type ScheduleInput = { start_at?: unknown; is_continuous?: unknown };
export type ResolvedSchedule = { ok: true; startAt: string | null; continuous: boolean } | { ok: false; error: string };

/** Valide les champs reçus de l’interface. start_at absent/vide = lancement immédiat. */
export function resolveSchedule(input: ScheduleInput, now: Date = new Date()): ResolvedSchedule {
  const continuous = input.is_continuous === true;
  const raw = input.start_at;
  if (raw === undefined || raw === null || raw === "") return { ok: true, startAt: null, continuous };
  if (typeof raw !== "string") return { ok: false, error: "Date de lancement invalide" };
  const time = new Date(raw).getTime();
  if (!Number.isFinite(time)) return { ok: false, error: "Date de lancement invalide" };
  if (time < now.getTime() + MIN_SCHEDULE_LEAD_MINUTES * MINUTE) {
    return { ok: false, error: `La date de lancement doit être dans au moins ${MIN_SCHEDULE_LEAD_MINUTES} minutes.` };
  }
  if (time > now.getTime() + MAX_SCHEDULE_DAYS * DAY) {
    return { ok: false, error: `La date de lancement ne peut pas dépasser ${MAX_SCHEDULE_DAYS} jours.` };
  }
  return { ok: true, startAt: new Date(time).toISOString(), continuous };
}

/** Début à envoyer à Meta : seulement s’il est encore dans le futur au moment du lancement (sinon la campagne démarre tout de suite). */
export function scheduledStartForMeta(startAt: string | null | undefined, now: Date = new Date()): string | null {
  if (!startAt) return null;
  const time = new Date(startAt).getTime();
  return Number.isFinite(time) && time > now.getTime() + 2 * MINUTE ? new Date(time).toISOString() : null;
}

/** Fin de diffusion : aucune en mode continu, sinon début (programmé ou maintenant) + durée. */
export function metaEndTime(input: { startAt?: string | null; durationDays: number; continuous?: boolean | null }, now: Date = new Date()): string | null {
  if (input.continuous) return null;
  if (!Number.isFinite(input.durationDays) || input.durationDays <= 0) return null;
  const start = scheduledStartForMeta(input.startAt, now);
  const base = start ? new Date(start).getTime() : now.getTime();
  return new Date(base + input.durationDays * DAY).toISOString();
}

const pad = (value: number) => String(value).padStart(2, "0");

/** ISO (UTC) → valeur d’un champ <input type="datetime-local"> dans le fuseau de l’utilisateur. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Valeur d’un champ datetime-local (fuseau de l’utilisateur) → ISO UTC, ou null si vide/invalide. */
export function localInputToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** Durée de référence enregistrée en diffusion continue (la colonne duration_days reste obligatoire : elle sert à l'estimation du budget). */
export const CONTINUOUS_REFERENCE_DAYS = 30;

/** Durée à enregistrer : la valeur saisie si elle est valable (1 à 90 jours), sinon, en diffusion continue uniquement, la durée de référence.
 *  Renvoie null quand la durée est invalide et que la campagne a une fin (l'appelant répond alors « Budget ou durée invalide »). */
export function resolveDurationDays(value: unknown, continuous: boolean): number | null {
  const days = Number(value);
  if (Number.isInteger(days) && days >= 1 && days <= 90) return days;
  return continuous ? CONTINUOUS_REFERENCE_DAYS : null;
}
