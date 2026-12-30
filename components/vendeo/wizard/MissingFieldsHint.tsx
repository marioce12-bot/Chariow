"use client";

import { AlertTriangle } from "lucide-react";

/**
 * Explique pourquoi le bouton « Suivant / Continuer » est grisé : liste ce qu'il
 * reste à renseigner ou à choisir. Ne s'affiche que s'il manque quelque chose.
 */
export function MissingFieldsHint({ missing, en, className = "" }: { missing: string[]; en: boolean; className?: string }) {
  if (missing.length === 0) return null;
  return (
    <p role="status" data-testid="missing-fields-hint" className={`flex items-start gap-1.5 text-xs text-amber-800 ${className}`}>
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        <strong>{en ? "To continue: " : "Pour continuer : "}</strong>
        {missing.join(" · ")}
      </span>
    </p>
  );
}
