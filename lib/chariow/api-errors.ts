import { ChariowApiError } from "./api-client";

export type ChariowApiErrorDetails = {
  status: number;
  message: string;
  missingScopes: string[];
  retryAfterSeconds?: number;
};

/** Return only safe, actionable API error details; never copy response bodies or credentials. */
export function getChariowApiErrorDetails(error: unknown): ChariowApiErrorDetails | null {
  if (!(error instanceof ChariowApiError)) return null;
  const missingScopes = error.missingScopes.filter((scope) => typeof scope === "string" && scope.trim());
  const message = error.status === 401
    ? "Reconnecte ta boutique avec une nouvelle clé"
    : error.status === 403
      ? missingScopes.length
        ? `La clé API Chariow ne dispose pas des autorisations requises. Scopes manquants : ${missingScopes.join(", ")}.`
        : "La clé API Chariow ne dispose pas des autorisations requises. Les scopes manquants n’ont pas été précisés par l’API."
      : error.status === 429
        ? `La limite de requêtes Chariow a été atteinte.${error.retryAfterSeconds === undefined ? "" : ` Réessaie dans ${error.retryAfterSeconds} seconde(s).`}`
        : error.message;
  return {
    status: error.status,
    message,
    missingScopes,
    ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
  };
}

export function retryAfterHeader(error: unknown): string | undefined {
  const details = getChariowApiErrorDetails(error);
  return details?.status === 429 && details.retryAfterSeconds !== undefined
    ? String(Math.ceil(details.retryAfterSeconds))
    : undefined;
}
