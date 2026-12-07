export const META_GRAPH_TIMEOUT_MS = 12_000;

export class MetaAuthenticationError extends Error {
  readonly code: number;

  constructor(message: string, code: number) {
    super(message);
    this.name = "MetaAuthenticationError";
    this.code = code;
  }
}

/** Bounds every Graph request, including pagination and endpoints outside api.ts. */
export function fetchMetaGraph(input: RequestInfo | URL, init: RequestInit = {}) {
  const timeout = AbortSignal.timeout(META_GRAPH_TIMEOUT_MS);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, cache: init.cache ?? "no-store", signal });
}

/** Builds a typed auth failure only for Meta's explicit invalid-token response. */
export function createMetaGraphError(error: unknown, status: number, fallback: string): Error {
  const details = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const message = typeof details.message === "string" ? details.message : fallback;
  const code = typeof details.code === "number" ? details.code : Number(details.code);
  const type = typeof details.type === "string" ? details.type : "";
  if (code === 190 || (code === 102 && type === "OAuthException")) {
    return new MetaAuthenticationError(message, code);
  }
  // Meta répond souvent « Invalid parameter » seul ; la vraie raison est dans error_user_title /
  // error_user_msg, avec error_subcode et fbtrace_id pour le support. Sans eux le message
  // enregistré ne permet pas de savoir quel champ est refusé : on les ajoute après le message.
  const extra: string[] = [];
  const title = typeof details.error_user_title === "string" ? details.error_user_title : "";
  const userMsg = typeof details.error_user_msg === "string" ? details.error_user_msg : "";
  if (title && title !== message) extra.push(title);
  if (userMsg && userMsg !== title && userMsg !== message) extra.push(userMsg);
  if (typeof details.error_subcode === "number") extra.push(`(subcode ${details.error_subcode})`);
  if (typeof details.fbtrace_id === "string") extra.push(`[fbtrace_id: ${details.fbtrace_id}]`);
  const base = message || `${fallback} (${status})`;
  return new Error(extra.length ? `${base} — ${extra.join(" — ")}` : base);
}

export function isMetaAuthenticationError(error: unknown): error is MetaAuthenticationError {
  return error instanceof MetaAuthenticationError;
}
