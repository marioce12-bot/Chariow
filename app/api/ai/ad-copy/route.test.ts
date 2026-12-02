import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ askText: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ user: { id: "u1" }, response: null }) }));
vi.mock("@/lib/ai/text", () => ({ askText: mocks.askText }));

import { POST } from "./route";

function call(body: Record<string, unknown>) {
  return POST(new Request("http://test/api/ai/ad-copy", { method: "POST", body: JSON.stringify(body) }));
}
const prompt = () => String(mocks.askText.mock.calls[0][0][0].content);

beforeEach(() => { mocks.askText.mockReset(); mocks.askText.mockResolvedValue("Texte généré"); });

describe("POST /api/ai/ad-copy language", () => {
  it("writes in English for an English product even when the interface is in French", async () => {
    const response = await call({ productName: "Freelance Starter Course", productDescription: "<p>Complete guide to get your first clients. Learn how to pitch and make money with your skills.</p>", locale: "fr" });
    expect(response.status).toBe(200);
    expect(prompt()).toContain("Écris en English, la langue du produit. Ne traduis rien.");
  });

  it("writes in French for a French product", async () => {
    await call({ productName: "Formation Boutique", productDescription: "Apprenez à créer votre boutique en ligne avec des leçons pas à pas pour les débutants.", locale: "en" });
    expect(prompt()).toContain("Écris en français, la langue du produit. Ne traduis rien.");
  });

  it("asks to keep the product's language, falling back to the interface language, when it is unclear", async () => {
    await call({ productName: "Pack Premium", productDescription: "", locale: "fr" });
    expect(prompt()).toContain("sans jamais les traduire");
    expect(prompt()).toContain("écris en français");
    expect(prompt()).not.toContain("la langue du produit. Ne traduis rien.");
  });

  it("sends the cleaned description to the model, not raw HTML", async () => {
    await call({ productName: "Course", productDescription: "<div><p>Learn <b>fast</b> with the best guide for you.</p></div>", locale: "fr" });
    expect(prompt()).toContain("Learn fast with the best guide for you.");
    expect(prompt()).not.toContain("<p>");
  });
});
