import { createHash } from "node:crypto";

const API_BASE_URL = "https://api.chariow.com/v1";
const ALLOWED_PATHS = new Set(["/store", "/products", "/sales"]);
const MIN_REQUEST_INTERVAL_MS = 650;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 3;
const MAX_RETRY_AFTER_SECONDS = 8;
const MAX_PAGES = 1000;

type ErrorOptions = {
  missingScopes?: string[];
  retryAfterSeconds?: number;
  responseFieldNames?: string[];
  cloudflareBlocked?: boolean;
};

/** An API error with only status and explicitly useful retry/scope metadata. */
export class ChariowApiError extends Error {
  readonly status: number;
  readonly missingScopes: string[];
  readonly retryAfterSeconds: number | undefined;
  readonly responseFieldNames: string[];
  readonly cloudflareBlocked: boolean;

  constructor(status: number, options: ErrorOptions = {}) {
    const message = status === 401
      ? "La clé API Chariow est invalide."
      : status === 403
        ? "La clé API Chariow ne dispose pas des autorisations requises."
        : status === 429
          ? "La limite de requêtes Chariow a été atteinte."
          : status === 0
            ? "La requête à l’API Chariow a échoué."
            : `La requête à l’API Chariow a échoué (HTTP ${status}).`;
    super(message);
    this.name = "ChariowApiError";
    this.status = status;
    this.missingScopes = options.missingScopes ?? [];
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.responseFieldNames = options.responseFieldNames ?? [];
    this.cloudflareBlocked = options.cloudflareBlocked ?? false;
  }
}

export type ChariowProbeStep = "store" | "products" | "sales";

/** Adds safe diagnostic context without retaining response values or credentials. */
export class ChariowProbeError extends Error {
  readonly step: ChariowProbeStep;
  readonly upstreamHttpStatus: number | null;
  readonly storeResponseFields: string[];
  readonly apiError: ChariowApiError | null;

  constructor(step: ChariowProbeStep, upstreamHttpStatus: number | null, storeResponseFields: string[] = [], apiError: ChariowApiError | null = null) {
    super(`Chariow key verification failed during ${step}.`);
    this.name = "ChariowProbeError";
    this.step = step;
    this.upstreamHttpStatus = upstreamHttpStatus;
    this.storeResponseFields = storeResponseFields;
    this.apiError = apiError;
  }
}

type LimiterState = { tail: Promise<void>; nextStartAt: number };
const limiters = new Map<string, LimiterState>();

function keyFingerprint(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

function wait(milliseconds: number): Promise<void> {
  if (milliseconds <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function withRateLimit<T>(fingerprint: string, notBefore: number, operation: () => Promise<T>): Promise<T> {
  let state = limiters.get(fingerprint);
  if (!state) {
    state = { tail: Promise.resolve(), nextStartAt: 0 };
    limiters.set(fingerprint, state);
  }

  const run = state.tail.then(async () => {
    const startsAt = Math.max(Date.now(), state!.nextStartAt, notBefore);
    await wait(startsAt - Date.now());
    state!.nextStartAt = Date.now() + MIN_REQUEST_INTERVAL_MS;
    return operation();
  });
  state.tail = run.then(() => undefined, () => undefined);
  return run;
}

function parseRetryAfter(header: string | null): number | undefined {
  if (header === null) return undefined;
  const value = header.trim();
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return undefined;
  return Math.max(0, (date - Date.now()) / 1000);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

async function readJson(response: Response): Promise<{ valid: boolean; value?: unknown }> {
  try {
    return { valid: true, value: await response.json() as unknown };
  } catch {
    return { valid: false };
  }
}

function scopesFrom(payload: unknown): { present: boolean; value?: unknown } {
  const errors = asRecord(asRecord(payload).errors);
  if (Object.prototype.hasOwnProperty.call(errors, "scopes")) {
    return { present: true, value: errors.scopes };
  }
  return { present: false };
}

function makeUrl(path: string, params?: Record<string, string | number | undefined>): URL {
  if (!ALLOWED_PATHS.has(path)) {
    throw new ChariowApiError(0);
  }
  const url = new URL(`${API_BASE_URL}${path}`);
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
  }
  return url;
}

/** Sends a request only to the fixed Chariow API host. */
export async function requestChariowApi(
  apiKey: string,
  path: string,
  params?: Record<string, string | number | undefined>,
): Promise<unknown> {
  const url = makeUrl(path, params);
  const fingerprint = keyFingerprint(apiKey);
  let notBefore = 0;

  for (let retry = 0; ; retry += 1) {
    let attempt: { response: Response; parsed?: { valid: boolean; value?: unknown } };
    try {
      attempt = await withRateLimit(fingerprint, notBefore, async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
          const response = await fetch(url, {
            method: "GET",
            headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
            signal: controller.signal,
          });
          const parsed = response.ok || response.status >= 400 ? await readJson(response) : undefined;
          return { response, parsed };
        } finally {
          clearTimeout(timeout);
        }
      });
    } catch {
      throw new ChariowApiError(0);
    }

    const { response, parsed } = attempt;
    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfter(response.headers.get("Retry-After"));
      const retryOptions: ErrorOptions = retryAfterSeconds === undefined ? {} : { retryAfterSeconds };
      if (retryAfterSeconds !== undefined && retryAfterSeconds > MAX_RETRY_AFTER_SECONDS) {
        throw new ChariowApiError(429, retryOptions);
      }
      if (retry >= MAX_RETRIES) throw new ChariowApiError(429, retryOptions);

      // Without server guidance, use a bounded 1/2/4 second exponential delay.
      const delaySeconds = retryAfterSeconds ?? 2 ** retry;
      notBefore = Date.now() + delaySeconds * 1000;
      continue;
    }

    if (!response.ok) {
      if (response.status === 403) {
        const scopes = parsed?.valid ? scopesFrom(parsed.value) : { present: false };
        const payload = parsed?.valid ? asRecord(parsed.value) : {};
        const missingScopes = scopes.present && Array.isArray(scopes.value)
          && scopes.value.every((scope) => typeof scope === "string" && scope.length > 0)
          ? scopes.value as string[]
          : [];
        throw new ChariowApiError(403, {
          ...(missingScopes.length ? { missingScopes } : {}),
          responseFieldNames: parsed?.valid ? responseFieldPaths(parsed.value) : [],
          cloudflareBlocked: payload.cloudflare_error === true,
        });
      }
      throw new ChariowApiError(response.status, {
        responseFieldNames: parsed?.valid ? responseFieldPaths(parsed.value) : [],
      });
    }

    if (!parsed?.valid) throw new ChariowApiError(response.status);
    return parsed.value;
  }
}

export type ChariowCoverage = {
  complete: boolean;
  pages: number;
  reason?: string;
};

export type ChariowPagesOptions = { maxPages?: number };

/** Retrieves product or sales pages without transforming their rows. */
export async function listChariowPages(
  apiKey: string,
  resource: "products" | "sales",
  params?: Record<string, string | number | undefined>,
  options: ChariowPagesOptions = {},
): Promise<{ data: unknown[]; coverage: ChariowCoverage }> {
  const maxPages = options.maxPages === undefined
    ? MAX_PAGES
    : Math.min(MAX_PAGES, Math.max(1, Math.floor(options.maxPages)));
  const data: unknown[] = [];
  const seenCursors = new Set<string>();
  let cursor = typeof params?.cursor === "string" ? params.cursor : undefined;
  if (cursor) seenCursors.add(cursor);
  let pages = 0;

  while (pages < maxPages) {
    const response = await requestChariowApi(apiKey, `/${resource}`, {
      ...params,
      per_page: 100,
      ...(cursor ? { cursor } : {}),
    });
    pages += 1;

    const envelope = asRecord(response);
    const rows = Array.isArray(response)
      ? response
      : Array.isArray(envelope.data)
        ? envelope.data
        : [];
    data.push(...rows);

    const pagination = asRecord(envelope.pagination);
    const nextValue = pagination.next_cursor;
    const nextCursor = typeof nextValue === "string" && nextValue.length > 0 ? nextValue : undefined;
    const explicitlyHasMore = pagination.has_more_pages === true;
    const explicitlyFinished = pagination.has_more_pages === false || nextValue === null;

    if (nextCursor) {
      if (seenCursors.has(nextCursor)) {
        return {
          data,
          coverage: { complete: false, pages, reason: "Chariow a renvoyé un curseur déjà parcouru." },
        };
      }
      seenCursors.add(nextCursor);
      cursor = nextCursor;
      if (pages >= maxPages) {
        return {
          data,
          coverage: { complete: false, pages, reason: "La limite de pages de cette collecte est atteinte." },
        };
      }
      continue;
    }

    if (explicitlyHasMore) {
      return {
        data,
        coverage: { complete: false, pages, reason: "Chariow indique d’autres pages sans fournir de curseur." },
      };
    }
    if (explicitlyFinished || rows.length < 100) {
      return { data, coverage: { complete: true, pages } };
    }
    return {
      data,
      coverage: { complete: false, pages, reason: "La fin de la liste n’a pas pu être confirmée par un curseur." },
    };
  }

  return {
    data,
    coverage: { complete: false, pages, reason: "La limite de pages de cette collecte est atteinte." },
  };
}

function responseFieldPaths(value: unknown, prefix = "", depth = 0): string[] {
  const record = asRecord(value);
  if (depth >= 4) return [];
  return Object.entries(record).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return [path, ...responseFieldPaths(child, path, depth + 1)];
  });
}

function storeRecordFromResponse(response: unknown): Record<string, unknown> {
  const root = asRecord(response);
  const data = asRecord(root.data);
  const candidates = [asRecord(data.store), asRecord(root.store), data, root];
  const idKeys = ["id", "store_id", "storeId", "uuid"];
  for (const candidate of candidates) {
    const key = idKeys.find((name) => candidate[name] !== undefined);
    if (!key) continue;
    const rawId = candidate[key];
    const id = typeof rawId === "string" || typeof rawId === "number" ? String(rawId).trim() : "";
    if (id && id.length <= 128 && !/[\u0000-\u001f\u007f]/.test(id)) {
      return { ...candidate, id };
    }
  }
  return candidates.find((candidate) => Object.keys(candidate).length > 0) ?? {};
}

async function runProbeStep(
  apiKey: string,
  step: ChariowProbeStep,
  params?: Record<string, string | number | undefined>,
  storeResponseFields: string[] = [],
): Promise<unknown> {
  try {
    return await requestChariowApi(apiKey, `/${step}`, params);
  } catch (error) {
    const status = error instanceof ChariowApiError ? error.status : null;
    const apiError = error instanceof ChariowApiError ? error : null;
    throw new ChariowProbeError(step, status, step === "store" && apiError ? apiError.responseFieldNames : storeResponseFields, apiError);
  }
}

/** Checks the store, products and sales scopes in sequence. */
export async function probeChariowApiKey(apiKey: string): Promise<{ store: unknown; storeResponseFields: string[] }> {
  const rawStore = await runProbeStep(apiKey, "store");
  const storeResponseFields = responseFieldPaths(rawStore);
  const store = storeRecordFromResponse(rawStore);
  await runProbeStep(apiKey, "products", { per_page: 1 }, storeResponseFields);
  await runProbeStep(apiKey, "sales", { per_page: 1 }, storeResponseFields);
  return { store, storeResponseFields };
}
