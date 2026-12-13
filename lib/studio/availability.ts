/**
 * Les formats du Studio (image, diaporama, vidéo) peuvent être mis en pause depuis la page admin
 * (réglage `studio_availability` de `platform_settings`). Sans réglage, le Studio reste en pause.
 */
export const STUDIO_AVAILABILITY_KEY = "studio_availability";

export function normalizeStudioPaused(value: unknown): boolean {
  const paused = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).paused : undefined;
  return typeof paused === "boolean" ? paused : true;
}

export function studioPausedBadge(en: boolean) {
  return en ? "Our team is improving this feature. It will be available again very soon." : "Notre équipe est en train d’améliorer cette fonctionnalité. Elle sera de nouveau disponible très bientôt.";
}

export function studioPausedShort(en: boolean) {
  return en ? "Unavailable for now" : "Indisponible pour le moment";
}
