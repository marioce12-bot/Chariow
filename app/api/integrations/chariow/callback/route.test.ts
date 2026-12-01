import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  from: vi.fn(),
  attemptMaybeSingle: vi.fn(),
  storeUpdate: vi.fn(),
  invalidateUserStoreList: vi.fn(),
  updateBrevoContact: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: () => "decrypted-verifier", encryptSecret: (value: string) => `encrypted:${value}` }));
vi.mock("@/lib/shop/cache", () => ({ invalidateUserStoreList: mocks.invalidateUserStoreList }));
vi.mock("@/lib/email", () => ({ updateBrevoContact: mocks.updateBrevoContact }));

import { GET } from "./route";

const userId = "fixture-owner";
const storeId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const redirectUri = "https://www.vendeo-studio.site/api/integrations/chariow/callback";

describe("Chariow OAuth callback client ID binding", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CHARIOW_OAUTH_ENABLED", "true");
    vi.stubEnv("CHARIOW_OAUTH_REDIRECT_URI", redirectUri);
    vi.stubEnv("CHARIOW_OAUTH_CLIENT_ID", "different-environment-client-id");

    const attemptsBuilder: Record<string, any> = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: mocks.attemptMaybeSingle,
      delete: vi.fn().mockReturnThis(),
    };
    const storesBuilder: Record<string, any> = {
      update: mocks.storeUpdate.mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
    };
    mocks.from.mockImplementation((table: string) => table === "oauth_connection_attempts" ? attemptsBuilder : storesBuilder);
    mocks.attemptMaybeSingle.mockResolvedValue({
      data: {
        store_id: storeId,
        code_verifier_encrypted: "encrypted-verifier",
        oauth_client_id: "client-id-saved-on-this-attempt",
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      },
      error: null,
    });
    mocks.requireUser.mockResolvedValue({ user: { id: userId }, supabase: { from: mocks.from } });

    fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error_description: "test rejection" }), { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("exchanges the code with the exact oauth_client_id saved for that attempt", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET(new Request("https://www.vendeo-studio.site/api/integrations/chariow/callback?code=oauth-code&state=attempt-state"));
    const tokenRequest = JSON.parse(fetchMock.mock.calls[0][1].body as string);

    expect(response.status).toBe(307);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe("https://mcp.chariow.com/public/oauth/token");
    expect(tokenRequest).toEqual(expect.objectContaining({
      grant_type: "authorization_code",
      client_id: "client-id-saved-on-this-attempt",
      code: "oauth-code",
      redirect_uri: redirectUri,
      code_verifier: "decrypted-verifier",
    }));
    expect(tokenRequest.client_id).not.toBe("different-environment-client-id");
  });

  it("does not process OAuth callbacks unless the explicit feature flag is enabled", async () => {
    vi.stubEnv("CHARIOW_OAUTH_ENABLED", "false");
    const response = await GET(new Request("https://www.vendeo-studio.site/api/integrations/chariow/callback?code=code&state=state"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/dashboard");
    expect(location.searchParams.get("chariow")).toBe("api-key-required");
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
