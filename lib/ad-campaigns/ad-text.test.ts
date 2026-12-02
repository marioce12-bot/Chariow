import { describe, expect, it } from "vitest";
import { htmlToAdText } from "./ad-text";

describe("htmlToAdText", () => {
  it("keeps the whole description, however long, without truncating it", () => {
    const long = Array.from({ length: 60 }, (_, index) => `Phrase numéro ${index + 1}.`).join(" ");
    const text = htmlToAdText(`<p>${long}</p>`);
    expect(text).toBe(long);
    expect(text.length).toBeGreaterThan(800);
    expect(text.endsWith("Phrase numéro 60.")).toBe(true);
  });

  it("keeps paragraphs, line breaks and list items on separate lines", () => {
    expect(htmlToAdText("<p>Premier paragraphe</p><p>Deuxième</p>")).toBe("Premier paragraphe\nDeuxième");
    expect(htmlToAdText("Ligne 1<br>Ligne 2<br/>Ligne 3")).toBe("Ligne 1\nLigne 2\nLigne 3");
    expect(htmlToAdText("<ul><li>Alpha</li><li>Beta</li></ul>")).toBe("• Alpha\n• Beta");
  });

  it("decodes entities and drops scripts, styles and tags", () => {
    expect(htmlToAdText("<style>p{color:red}</style><b>Caf&eacute;</b> &amp; th&#233; &nbsp;chaud&hellip; &#x1F525;")).toBe("Café & thé chaud… 🔥");
    expect(htmlToAdText("<script>alert(1)</script>Texte")).toBe("Texte");
  });

  it("collapses extra spaces and blank lines, and handles empty input", () => {
    expect(htmlToAdText("<p>A   B</p>\n\n\n\n<p>C</p>")).toBe("A B\n\nC");
    expect(htmlToAdText(null)).toBe("");
    expect(htmlToAdText("")).toBe("");
  });
});
