import { describe, expect, it } from "vitest";
import { getGreeting } from "./greetings";

describe("getGreeting — thème de Noël", () => {
  const date = new Date("2026-12-20T08:00:00");
  it("remplace les salutations habituelles par des vœux de Noël", () => {
    for (let day = 0; day < 14; day++) {
      const d = new Date(date.getTime() + day * 86_400_000);
      expect(getGreeting("Marioce", "fr", d, true)).toMatch(/Noël|Ho ?ho ?ho|Père Noël/i);
      expect(getGreeting("Marioce", "en", d, true)).toMatch(/Christmas|Ho ?ho ?ho|Santa/i);
      expect(getGreeting("Marioce", "fr", d, true)).toContain("Marioce");
    }
  });
  it("garde les salutations habituelles sans le thème", () => {
    expect(getGreeting("Marioce", "fr", date)).not.toMatch(/Noël/);
  });
});
