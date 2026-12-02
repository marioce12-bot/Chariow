import { describe, expect, it } from "vitest";
import { detectTextLanguage } from "./language";

describe("detectTextLanguage", () => {
  it("recognises an English product", () => {
    expect(detectTextLanguage("Complete guide to build your first online business. Learn how to start and grow it with step by step lessons for beginners.")).toBe("en");
    expect(detectTextLanguage("The Ultimate Freelance Course. This course will teach you how to get clients and make money from your skills.")).toBe("en");
  });

  it("recognises a French product", () => {
    expect(detectTextLanguage("Formation complète pour créer votre première boutique en ligne. Apprenez à vendre avec des leçons pas à pas.")).toBe("fr");
    expect(detectTextLanguage("Le guide pour apprendre l'anglais sans stress, avec des exercices et des audios.")).toBe("fr");
  });

  it("returns null when the text is too short, mixed or empty", () => {
    expect(detectTextLanguage("Pack Premium")).toBeNull();
    expect(detectTextLanguage("")).toBeNull();
    expect(detectTextLanguage(null)).toBeNull();
    expect(detectTextLanguage("Excel Mastery Pro 2026")).toBeNull();
  });
});
