import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  from: vi.fn(),
  resolveUserMaxStores: vi.fn(),
  invalidateUserStoreList: vi.fn(),
  storeMaybeSingle: vi.fn(),
  storeUpdate: vi.fn(),
  storeInsert: vi.fn(),
  storeDelete: vi.fn(),
  storeSingle: vi.fn(),
  attemptInsert: vi.fn(),
  attemptDelete: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/crypto", () => ({ encryptSecret: (value: string) => `encrypted:${value}` }));
vi.mock("@/lib/plans", () => ({ resolveUserMaxStores: mocks.resolveUserMaxStores }));
vi.mock("@/lib/shop/cache", () => ({ invalidateUserStoreList: mocks.invalidateUserStoreList }));

import { GET } from "./route";

const storeId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const userId = "fixture-owner";
const redirectUri = "https://www.vendeo-studio.site/api/integrations/chariow/callback";

function request() {
  return new Request(`https://www.vendeo-studio.site/api/integrations/chariow/connect?store_id=${storeId}`);
}

function rejection(status = 400, body: unknown = { error: "invalid_redirect_uri", error_description: "redirect_uri is not registered" }) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("Chariow OAuth connection start", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let storeBuilder: Record<string, any>;
  let attemptBuilder: Record<string, any>;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CHARIOW_OAUTH_ENABLED", "true");
    vi.stubEnv("CHARIOW_OAUTH_REDIRECT_URI", redirectUri);
    vi.stubEnv("CHARIOW_OAUTH_CLIENT_ID", "static-client-id");
    mocks.resolveUserMaxStores.mockResolvedValue(3);
    mocks.storeMaybeSingle.mockResolvedValue({ data: { id: storeId }, error: null });
    mocks.storeUpdate.mockResolvedValue({ error: null });
    mocks.storeInsert.mockReturnValue(undefined);
    mocks.storeSingle.mockResolvedValue({ data: { id: "new-store-id" }, error: null });
    mocks.storeDelete.mockResolvedValue({ error: null });
    mocks.attemptInsert.mockResolvedValue({ error: null });
    mocks.attemptDelete.mockResolvedValue({ error: null });

    storeBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: mocks.storeMaybeSingle,
      update: mocks.storeUpdate.mockReturnThis(),
      insert: mocks.storeInsert.mockReturnThis(),
      delete: mocks.storeDelete.mockReturnThis(),
      single: mocks.storeSingle,
    };
    attemptBuilder = {
      insert: mocks.attemptInsert,
      delete: mocks.attemptDelete.mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
    };
    mocks.from.mockImplementation((table: string) => table === "stores" ? storeBuilder : attemptBuilder);
    mocks.requireUser.mockResolvedValue({
      user: { id: userId },
      supabase: { from: mocks.from },
    });

    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does not start OAuth unless the explicit feature flag is enabled", async () => {
    vi.stubEnv("CHARIOW_OAUTH_ENABLED", "false");
    const response = await GET(request());
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ code: "CHARIOW_API_KEY_REQUIRED" });
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends application_type=web and falls back to the configured static client after invalid_redirect_uri", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(rejection(400));

    const response = await GET(request());
    const authorizeUrl = new URL(response.headers.get("location")!);
    const registrationPayload = JSON.parse(fetchMock.mock.calls[0][1].body as string);

    expect(response.status).toBe(307);
    expect(authorizeUrl.origin + authorizeUrl.pathname).toBe("https://mcp.chariow.com/public/oauth/authorize");
    expect(authorizeUrl.searchParams.get("client_id")).toBe("static-client-id");
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(redirectUri);
    expect(registrationPayload).toEqual(expect.objectContaining({
      application_type: "web",
      redirect_uris: [redirectUri],
    }));
    expect(mocks.attemptInsert).toHaveBeenCalledWith(expect.objectContaining({
      store_id: storeId,
      oauth_client_id: "static-client-id",
    }));
    expect(log).toHaveBeenCalledWith("Chariow OAuth dynamic registration failed", expect.objectContaining({
      status: 400,
      redirect_uri: redirectUri,
      response_body: expect.objectContaining({
        error: "invalid_redirect_uri",
        error_description: "redirect_uri is not registered",
      }),
    }));
    expect(mocks.storeUpdate).toHaveBeenCalledWith(expect.objectContaining({ connection_status: "pending" }));
  });

  it("shows the refusal state for a 4xx when no static client is configured and leaves the store untouched", async () => {
    vi.stubEnv("CHARIOW_OAUTH_CLIENT_ID", "");
    fetchMock.mockResolvedValueOnce(rejection(400));

    const response = await GET(request());

    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/dashboard");
    expect(response.headers.get("set-cookie")).toContain("vendeo_chariow_status=refused");
    expect(mocks.storeUpdate).not.toHaveBeenCalled();
    expect(mocks.storeInsert).not.toHaveBeenCalled();
    expect(mocks.attemptInsert).not.toHaveBeenCalled();
  });

  it("shows the unreachable state after a network error and preserves the store state", async () => {
    vi.stubEnv("CHARIOW_OAUTH_CLIENT_ID", "");
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const response = await GET(request());

    expect(response.status).toBe(307);
    expect(response.headers.get("set-cookie")).toContain("vendeo_chariow_status=unavailable");
    expect(mocks.storeUpdate).not.toHaveBeenCalled();
    expect(mocks.storeInsert).not.toHaveBeenCalled();
    expect(mocks.attemptInsert).not.toHaveBeenCalled();
  });

  it("classifies a 5xx registration response as unreachable", async () => {
    vi.stubEnv("CHARIOW_OAUTH_CLIENT_ID", "");
    fetchMock.mockResolvedValueOnce(rejection(503, { error: "temporarily_unavailable" }));

    const response = await GET(request());

    expect(response.headers.get("set-cookie")).toContain("vendeo_chariow_status=unavailable");
    expect(mocks.storeUpdate).not.toHaveBeenCalled();
  });

  it("uses the static client after a network error when one is configured", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const response = await GET(request());
    const authorizeUrl = new URL(response.headers.get("location")!);

    expect(authorizeUrl.searchParams.get("client_id")).toBe("static-client-id");
    expect(mocks.attemptInsert).toHaveBeenCalledWith(expect.objectContaining({ oauth_client_id: "static-client-id" }));
  });

  it.each([
    "",
    "http://www.vendeo-studio.site/api/integrations/chariow/callback",
    "https://www.vendeo-studio.site/api/integrations/chariow/wrong",
    "https://www.vendeo-studio.site/api/integrations/chariow/call back",
    "https://www.vendeo-studio.site/api/integrations/chariow/callback?next=/dashboard",
  ])("rejects an invalid redirect URI (%s) before authentication or any network call", async (invalidUri) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("CHARIOW_OAUTH_REDIRECT_URI", invalidUri);

    const response = await GET(request());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Configuration OAuth Chariow invalide" });
    expect(log).toHaveBeenCalledWith("Invalid CHARIOW_OAUTH_REDIRECT_URI", expect.objectContaining({ reason: expect.any(String) }));
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
