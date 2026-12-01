import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  createAdminClient: vi.fn(),
  resolveUserMaxStores: vi.fn(),
  invalidateUserStoreList: vi.fn(),
  probeChariowApiKey: vi.fn(),
  userFrom: vi.fn(),
  adminFrom: vi.fn(),
  encryptSecret: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/plans", () => ({ resolveUserMaxStores: mocks.resolveUserMaxStores }));
vi.mock("@/lib/shop/cache", () => ({ invalidateUserStoreList: mocks.invalidateUserStoreList }));
vi.mock("@/lib/crypto", () => ({ encryptSecret: mocks.encryptSecret }));
vi.mock("@/lib/chariow/api-client", () => ({
  probeChariowApiKey: mocks.probeChariowApiKey,
  ChariowProbeError: class extends Error {
    step: string;
    upstreamHttpStatus: number | null;
    storeResponseFields: string[];
    apiError: Error | null;
    constructor(step: string, upstreamHttpStatus: number | null, storeResponseFields: string[] = [], apiError: Error | null = null) {
      super("Probe failed");
      this.step = step;
      this.upstreamHttpStatus = upstreamHttpStatus;
      this.storeResponseFields = storeResponseFields;
      this.apiError = apiError;
    }
  },
  ChariowApiError: class extends Error {
    status: number;
    missingScopes: string[];
    retryAfterSeconds?: number;
    constructor(status: number, options: { missingScopes?: string[]; retryAfterSeconds?: number } = {}) {
      super(`api status ${status}`);
      this.status = status;
      this.missingScopes = options.missingScopes ?? [];
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
  },
}));

import { POST } from "./route";

const USER_ID = "user-test";
const API_KEY = "sk_test_never-return-this-secret";
const STORE_ID = "store_abcd1234";

function builder(result: unknown, mutationResult: unknown = result, state: { operation?: string; values?: unknown } = {}) {
  const query: Record<string, any> = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    update: vi.fn((values: unknown) => { state.operation = "update"; state.values = values; return query; }),
    insert: vi.fn((values: unknown) => { state.operation = "insert"; state.values = values; return query; }),
    single: vi.fn(async () => mutationResult),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

function setup({
  ownStores = [],
  keyOwners = [],
  count = 0,
  savedStore = { id: "vendeo-store-id", platform: "chariow", store_name: "Test store", chariow_store_id: STORE_ID, is_active: true, connection_status: "connected", has_api_key: true },
}: {
  ownStores?: unknown[];
  keyOwners?: unknown[];
  count?: number;
  savedStore?: unknown;
} = {}) {
  const inserted: Array<Record<string, unknown>> = [];
  const updated: Array<Record<string, unknown>> = [];
  let userQuery = 0;
  const userSupabase = {
    from: vi.fn((table: string) => {
      if (table !== "stores") throw new Error(`Unexpected table ${table}`);
      userQuery += 1;
      if (userQuery === 1) return builder({ data: ownStores, error: null });
      if (userQuery === 2) return builder({ data: null, count, error: null });
      const state: { operation?: string; values?: unknown } = {};
      const result = builder({ data: savedStore, error: null }, { data: savedStore, error: null }, state);
      result.insert.mockImplementation((values: Record<string, unknown>) => { inserted.push(values); return result; });
      result.update.mockImplementation((values: Record<string, unknown>) => { updated.push(values); return result; });
      return result;
    }),
  };
  const adminSupabase = {
    from: vi.fn((table: string) => {
      if (table !== "stores") throw new Error(`Unexpected admin table ${table}`);
      return builder({ data: keyOwners, error: null });
    }),
  };
  mocks.requireUser.mockResolvedValue({ user: { id: USER_ID }, supabase: userSupabase });
  mocks.createAdminClient.mockReturnValue(adminSupabase);
  mocks.resolveUserMaxStores.mockResolvedValue(3);
  mocks.encryptSecret.mockImplementation(() => "encrypted:opaque-ciphertext");
  mocks.probeChariowApiKey.mockResolvedValue({ store: { id: STORE_ID, name: "Test store", logo_url: "https://cdn.example/store.png" }, storeResponseFields: ["data.store.id", "data.store.name"] });
  return { inserted, updated, userSupabase, adminSupabase };
}

function request(body: unknown) {
  return new Request("https://vendeo.example/api/integrations/chariow/api-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function responseBody(response: Response) {
  return response.json() as Promise<Record<string, any>>;
}

beforeEach(() => {
  vi.resetAllMocks();
  setup();
});

afterEach(() => vi.restoreAllMocks());

describe("POST /api/integrations/chariow/api-key", () => {
  it("rejects a value that does not start with sk_ without contacting Chariow", async () => {
    const response = await POST(request({ apiKey: "bad-key" }));
    expect(response.status).toBe(400);
    expect(await responseBody(response)).toMatchObject({ code: "INVALID_KEY_FORMAT" });
    expect(mocks.probeChariowApiKey).not.toHaveBeenCalled();
  });

  it("logs only safe failure metadata with the save step and store field names", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    setup({ ownStores: [{ id: "vendeo-row", platform: "chariow", chariow_store_id: "a-different-store", is_active: true, connection_status: "connected", chariow_api_key_encrypted: null }] });
    mocks.probeChariowApiKey.mockResolvedValue({ store: { id: "store_ab12", name: "Private Store Name" }, storeResponseFields: ["data.store.id", "data.store.name"] });
    const response = await POST(request({ apiKey: API_KEY, storeId: "vendeo-row" }));
    expect(response.status).toBe(409);
    expect(errorSpy).toHaveBeenCalledWith("[chariow-api-key] connection_failed", {
      code: "STORE_MISMATCH", step: "save", upstreamHttpStatus: 200,
      storeResponseFields: ["data.store.id", "data.store.name"],
    });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(API_KEY);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("Private Store Name");
  });

  it("returns a clear invalid-key message for Chariow 401", async () => {
    const ApiError = (await import("@/lib/chariow/api-client")).ChariowApiError;
    mocks.probeChariowApiKey.mockRejectedValue(new ApiError(401));
    const response = await POST(request({ apiKey: API_KEY }));
    expect(response.status).toBe(400);
    expect(await responseBody(response)).toMatchObject({ code: "INVALID_API_KEY" });
  });

  it("returns the exact scopes supplied by Chariow for 403", async () => {
    const ApiError = (await import("@/lib/chariow/api-client")).ChariowApiError;
    mocks.probeChariowApiKey.mockRejectedValue(new ApiError(403, { missingScopes: ["sales.read"] }));
    const response = await POST(request({ apiKey: API_KEY }));
    expect(response.status).toBe(403);
    expect(await responseBody(response)).toMatchObject({ code: "MISSING_SCOPES", missing_scopes: ["sales.read"] });
  });

  it("logs the failed upstream step and status without response values", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { ChariowProbeError, ChariowApiError: ApiError } = await import("@/lib/chariow/api-client");
    const upstreamError = new ApiError(422);
    mocks.probeChariowApiKey.mockRejectedValue(new ChariowProbeError("products", 422, ["data.store.id", "data.store.name"], upstreamError));
    const response = await POST(request({ apiKey: API_KEY }));
    expect(await responseBody(response)).toMatchObject({ code: "CHARIOW_API_ERROR" });
    expect(errorSpy).toHaveBeenCalledWith("[chariow-api-key] connection_failed", {
      code: "CHARIOW_API_ERROR", step: "products", upstreamHttpStatus: 422,
      storeResponseFields: ["data.store.id", "data.store.name"],
    });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(API_KEY);
  });

  it("does not claim default missing scopes when Chariow omits the exact list", async () => {
    const ApiError = (await import("@/lib/chariow/api-client")).ChariowApiError;
    mocks.probeChariowApiKey.mockRejectedValue(new ApiError(403));
    const response = await POST(request({ apiKey: API_KEY }));
    const body = await responseBody(response);
    expect(response.status).toBe(403);
    expect(body.code).toBe("MISSING_SCOPES");
    expect(body.missing_scopes).toBeUndefined();
    expect(body.error).not.toContain("store.read");
    expect(body.error).not.toContain("products.read");
    expect(body.error).not.toContain("sales.read");
  });

  it("preserves the retry delay when Chariow responds with 429", async () => {
    const ApiError = (await import("@/lib/chariow/api-client")).ChariowApiError;
    mocks.probeChariowApiKey.mockRejectedValue(new ApiError(429, { retryAfterSeconds: 3 }));
    const response = await POST(request({ apiKey: API_KEY }));
    expect(response.status).toBe(429);
    expect(await responseBody(response)).toMatchObject({ code: "RATE_LIMITED", retry_after_seconds: 3 });
  });

  it("encrypts the submitted key and never returns it in the response", async () => {
    const { inserted } = setup();
    const response = await POST(request({ apiKey: API_KEY }));
    const text = await response.text();
    expect(response.status).toBe(201);
    expect(mocks.probeChariowApiKey).toHaveBeenCalledWith(API_KEY);
    expect(mocks.encryptSecret).toHaveBeenCalledWith(API_KEY);
    expect(inserted).toHaveLength(1);
    expect(inserted[0].chariow_api_key_encrypted).toBe("encrypted:opaque-ciphertext");
    expect(JSON.stringify(inserted[0])).not.toContain(API_KEY);
    expect(text).not.toContain(API_KEY);
    expect(text).not.toContain("encrypted:");
  });

  it("reuses an expired OAuth-era store row instead of inserting a duplicate", async () => {
    const { inserted, updated } = setup({ ownStores: [{
      id: "old-chariow-store",
      platform: "chariow",
      chariow_store_id: STORE_ID,
      is_active: true,
      connection_status: "expired",
      chariow_api_key_encrypted: null,
    }] });
    const response = await POST(request({ apiKey: API_KEY }));
    expect(response.status).toBe(200);
    expect(inserted).toHaveLength(0);
    expect(updated).toHaveLength(1);
  });

  it("does not create another active connection when another account owns the same Chariow store", async () => {
    const { inserted } = setup({ keyOwners: [{ id: "other-store", user_id: "another-user" }] });
    const response = await POST(request({ apiKey: API_KEY }));
    expect(response.status).toBe(409);
    expect(await responseBody(response)).toMatchObject({ code: "STORE_ALREADY_CONNECTED" });
    expect(inserted).toHaveLength(0);
  });
});
