import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ decryptSecret: vi.fn(), listChariowPages: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: mocks.decryptSecret }));
vi.mock("./api-client", () => ({ listChariowPages: mocks.listChariowPages }));
import { getRecoveryPaymentUrl, loadRecoveryProducts } from "./product-links";

const product = { id: "p-1", name: "Guide", url: "https://shop.example/guide" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.decryptSecret.mockReturnValue("sk_private_key");
  mocks.listChariowPages.mockResolvedValue({ data: [{ id: "p-1", name: "Guide", url: "https://shop.example/guide" }], coverage: { complete: true, pages: 1 } });
});

describe("loadRecoveryProducts", () => {
  it("decrypts the saved API key and reads the complete REST product catalog", async () => {
    await expect(loadRecoveryProducts({ chariow_api_key_encrypted: "ciphertext" })).resolves.toEqual([{ id: "p-1", name: "Guide", url: "https://shop.example/guide", urlIsFallback: false }]);
    expect(mocks.decryptSecret).toHaveBeenCalledWith("ciphertext");
    expect(mocks.listChariowPages).toHaveBeenCalledWith("sk_private_key", "products");
  });

  it("does not call Chariow for a store without an API key", async () => {
    await expect(loadRecoveryProducts({ chariow_api_key_encrypted: null })).resolves.toEqual([]);
    expect(mocks.decryptSecret).not.toHaveBeenCalled();
    expect(mocks.listChariowPages).not.toHaveBeenCalled();
  });
});

describe("getRecoveryPaymentUrl", () => {
  it("prefers an explicit payment or checkout URL on the sale", () => {
    expect(getRecoveryPaymentUrl({
      payment_url: "https://pay.example/checkout/abc",
      product_id: "p-1",
    }, [product])).toBe("https://pay.example/checkout/abc");
    expect(getRecoveryPaymentUrl({ payment: { url: "https://pay.example/pay" } })).toBe("https://pay.example/pay");
  });

  it("uses a catalog URL only for an exact product ID", () => {
    expect(getRecoveryPaymentUrl({ product: { id: "p-1" } }, [product])).toBe(product.url);
    expect(getRecoveryPaymentUrl({ product_name: "Guide" }, [product])).toBeNull();
    expect(getRecoveryPaymentUrl({ product_id: "p-10" }, [product])).toBeNull();
  });

  it("rejects insecure, credential-bearing URLs and catalog home fallbacks", () => {
    expect(getRecoveryPaymentUrl({ checkout_url: "http://pay.example/checkout" }, [product])).toBeNull();
    expect(getRecoveryPaymentUrl({ checkout_url: "https://user:pass@pay.example/checkout" }, [product])).toBeNull();
    expect(getRecoveryPaymentUrl({ product_id: "p-1" }, [{ ...product, url: "https://shop.example", urlIsFallback: true }])).toBeNull();
    expect(getRecoveryPaymentUrl({ checkout_url: "https://user:pass@pay.example/checkout", product_id: "missing" })).toBeNull();
  });

  it("does not synthesize a page from a product reference or ID", () => {
    expect(getRecoveryPaymentUrl({ product: { id: "p-1", reference: "my-product" } })).toBeNull();
  });
});
