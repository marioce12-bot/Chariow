/**
 * Les formats du Studio (image, diaporama, vidéo) sont temporairement indisponibles
 * pendant leur amélioration. Passer à `false` pour les réactiver partout.
 */
export const STUDIO_FORMATS_PAUSED = true;

export function studioPausedBadge(en: boolean) {
  return en ? "We’re improving this — available again soon" : "En cours d’amélioration — bientôt de nouveau disponible";
}

export function studioPausedShort(en: boolean) {
  return en ? "Coming back soon" : "Bientôt de retour";
}
