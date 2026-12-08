/**
 * Les formats du Studio (image, diaporama, vidéo) sont temporairement indisponibles
 * pendant leur amélioration. Passer à `false` pour les réactiver partout.
 */
export const STUDIO_FORMATS_PAUSED = true;

export function studioPausedBadge(en: boolean) {
  return en ? "Our team is improving this feature. It will be available again very soon." : "Notre équipe est en train d’améliorer cette fonctionnalité. Elle sera de nouveau disponible très bientôt.";
}

export function studioPausedShort(en: boolean) {
  return en ? "Unavailable for now" : "Indisponible pour le moment";
}
