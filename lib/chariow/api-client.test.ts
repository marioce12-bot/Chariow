import { afterEach, describe, expect, it, vi } from "vitest";
import { ChariowApiError, ChariowProbeError, listChariowPages, probeChariowApiKey, requestChariowApi } from "./api-client";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function drain<T>(promise: Promise<T>, maxSeconds = 30): Promise<T> {
  let settled = false;
  let value: T | undefined;
  let failure: unknown;
  promise.then(
    (result) => { value = result; settled = true; },
    (error) => { failure = error; settled = true; },
  );
  for (let elapsed = 0; !settled && elapsed < maxSeconds; elapsed += 1) {
    await vi.advanceTimersByTimeAsync(1000);
  }
  if (!settled) throw new Error("Test promise did not settle while advancing fake timers.");
  if (failure !== undefined) throw failure;
  return value as T;
}

const jsonResponse = (value: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(value), { status, headers });

describe("Chariow API client", () => {
  it("uses the fixed HTTPS base URL and Bearer authorization", async () => {
    const key = "sk_test_base_auth_unique";
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: { store: { id: "store-1" } } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestChariowApi(key, "/store")).resolves.toEqual({ data: { store: { id: "store-1" } } });
    const [input, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(input.href).toBe("https://api.chariow.com/v1/store");
    expect(new URL(String(input)).protocol).toBe("https:");
    expect(new URL(String(input)).hostname).toBe("api.chariow.com");
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${key}`);
    expect(init.method).toBe("GET");
  });

  it("refuses arbitrary or absolute endpoint paths before fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestChariowApi("sk_invalid_path", "https://attacker.example/steal")).rejects.toBeInstanceOf(ChariowApiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("follows multiple product pages and forwards the cursor with per_page 100", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: "p1" }], pagination: { next_cursor: "cursor-2", has_more_pages: true } }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: "p2" }], pagination: { next_cursor: null, has_more_pages: false } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await drain(listChariowPages("sk_test_pages_unique", "products", { status: "published", per_page: 4 }));
    expect(result).toEqual({ data: [{ id: "p1" }, { id: "p2" }], coverage: { complete: true, pages: 2 } });
    const first = new URL(String(fetchMock.mock.calls[0][0]));
    const second = new URL(String(fetchMock.mock.calls[1][0]));
    expect(first.pathname).toBe("/v1/products");
    expect(first.searchParams.get("per_page")).toBe("100");
    expect(first.searchParams.get("status")).toBe("published");
    expect(first.searchParams.has("cursor")).toBe(false);
    expect(second.searchParams.get("per_page")).toBe("100");
    expect(second.searchParams.get("cursor")).toBe("cursor-2");
  });

  it("surfaces 401 without including the API key or response content", async () => {
    const key = "sk_super_secret_401_unique";
    const fetchMock = vi.fn().mockResolvedValue(new Response("private server detail", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const error = await requestChariowApi(key, "/store").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChariowApiError);
    expect(error).toMatchObject({ status: 401 });
    expect((error as Error).message).not.toContain(key);
    expect((error as Error).message).not.toContain("private server detail");
  });

  it("exposes exactly errors.scopes for 403 without copying the response payload", async () => {
    const key = "sk_super_secret_403_unique";
    const scopes = ["products.read", "sales.read"];
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ errors: { scopes }, private: "do-not-copy" }, 403));
    vi.stubGlobal("fetch", fetchMock);
    const error = await requestChariowApi(key, "/products").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChariowApiError);
    expect(error).toMatchObject({ status: 403, missingScopes: scopes });
    expect(Object.keys(error as object)).toEqual(expect.arrayContaining(["status", "missingScopes"]));
    expect((error as Error).message).not.toContain(key);
    expect((error as Error).message).not.toContain("do-not-copy");
    expect((error as Error).message).not.toContain("products.read");
  });

  it("does not invent missing scopes when a 403 has a malformed errors.scopes list", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ errors: { message: "forbidden", scopes: ["sales.read", 42] }, private: "do-not-copy" }, 403));
    vi.stubGlobal("fetch", fetchMock);
    const error = await requestChariowApi("sk_super_secret_403_missing_unique", "/sales").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChariowApiError);
    expect(error).toMatchObject({ status: 403, missingScopes: [] });
    expect((error as Error).message).not.toContain("do-not-copy");
  });

  it("obeys Retry-After exactly and propagates delays above eight seconds without retrying", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 30, 0, 0, 0) });
    const key = "sk_super_secret_retry_unique";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("limited", { status: 429, headers: { "Retry-After": "2" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const request = requestChariowApi(key, "/sales");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(request).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const tooLongFetch = vi.fn().mockResolvedValueOnce(new Response("private rate-limit body", { status: 429, headers: { "Retry-After": "9" } }));
    vi.stubGlobal("fetch", tooLongFetch);
    const tooLong = await requestChariowApi("sk_super_secret_long_retry_unique", "/sales").catch((caught: unknown) => caught);
    expect(tooLong).toBeInstanceOf(ChariowApiError);
    expect(tooLong).toMatchObject({ status: 429, retryAfterSeconds: 9 });
    expect((tooLong as Error).message).not.toContain("private rate-limit body");
    expect((tooLong as Error).message).not.toContain("sk_super_secret_long_retry_unique");
    expect(tooLongFetch).toHaveBeenCalledTimes(1);
  });

  it("uses bounded exponential 1/2 second retries when Retry-After is absent", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 30, 0, 0, 0) });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("limited", { status: 429 }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const request = requestChariowApi("sk_test_backoff_unique", "/products");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(request).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("reports repeated cursors and the page cap as incomplete coverage", async () => {
    vi.useFakeTimers();
    const repeatedFetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: "p1" }], pagination: { next_cursor: "repeat", has_more_pages: true } }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: "p2" }], pagination: { next_cursor: "repeat", has_more_pages: true } }));
    vi.stubGlobal("fetch", repeatedFetch);
    const repeated = await drain(listChariowPages("sk_test_repeat_cursor_unique", "products"));
    expect(repeated.data).toEqual([{ id: "p1" }, { id: "p2" }]);
    expect(repeated.coverage).toMatchObject({ complete: false, pages: 2 });
    expect(repeated.coverage.reason).toMatch(/curseur déjà parcouru/);

    const cappedFetch = vi.fn().mockResolvedValue(jsonResponse({ data: [{ id: "p1" }], pagination: { next_cursor: "more", has_more_pages: true } }));
    vi.stubGlobal("fetch", cappedFetch);
    const capped = await drain(listChariowPages("sk_test_page_limit_unique", "sales", undefined, { maxPages: 1 }));
    expect(capped.coverage).toMatchObject({ complete: false, pages: 1 });
    expect(capped.coverage.reason).toMatch(/limite de pages/);
    expect(cappedFetch).toHaveBeenCalledTimes(1);
  });

  it("probes store, products and sales sequentially with the required page sizes", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { store: { id: "store-1", name: "Demo" } } }))
      .mockResolvedValueOnce(jsonResponse({ data: [], pagination: { has_more_pages: false } }))
      .mockResolvedValueOnce(jsonResponse({ data: [], pagination: { has_more_pages: false } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(drain(probeChariowApiKey("sk_test_probe_unique"))).resolves.toEqual({
      store: { id: "store-1", name: "Demo" },
      storeResponseFields: ["data", "data.store", "data.store.id", "data.store.name"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const urls = fetchMock.mock.calls.map(([input]) => new URL(String(input)));
    expect(urls.map((url) => url.pathname)).toEqual(["/v1/store", "/v1/products", "/v1/sales"]);
    expect(urls[0].searchParams.has("per_page")).toBe(false);
    expect(urls[1].searchParams.get("per_page")).toBe("1");
    expect(urls[2].searchParams.get("per_page")).toBe("1");
  });

  it.each([
    ["nested data.store.id", { data: { store: { id: "store_ab12", name: "Shop" } } }, "store_ab12"],
    ["top-level store_id without store_ prefix", { store_id: "ab12-34" }, "ab12-34"],
    ["data.storeId", { data: { storeId: "shop:ab12" } }, "shop:ab12"],
    ["opaque root id", { id: "legacy/store+42" }, "legacy/store+42"],
  ])("extracts a store identifier from %s", async (_label, payload, expectedId) => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(payload))
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({ data: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await drain(probeChariowApiKey("sk_test_flexible_store_id"));
    expect((result.store as Record<string, unknown>).id).toBe(expectedId);
  });

  it("reports the exact failed probe step for the observed Cloudflare 403 JSON response", async () => {
    const observedCloudflareShape = {
      type: "urn:example:blocked", title: "Access denied", status: 403,
      detail: "Request blocked", instance: "/v1/store", error_code: 1020,
      error_name: "access_denied", error_category: "security", ray_id: "test-ray",
      cloudflare_error: true, retryable: false,
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(observedCloudflareShape, 403)));
    await expect(probeChariowApiKey("sk_test_cloudflare_shape")).rejects.toMatchObject({
      name: "ChariowProbeError", step: "store", upstreamHttpStatus: 403,
      storeResponseFields: ["type", "title", "status", "detail", "instance", "error_code", "error_name", "error_category", "ray_id", "cloudflare_error", "retryable"],
    } satisfies Partial<ChariowProbeError>);
  });
});
