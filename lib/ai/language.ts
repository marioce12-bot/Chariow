/** Détection simple (anglais / français) de la langue d'un texte produit, sans appel externe. */

const ENGLISH = new Set(["the", "and", "of", "to", "in", "is", "for", "with", "you", "your", "that", "this", "are", "on", "it", "how", "will", "can", "from", "by", "be", "as", "we", "our", "what", "learn", "get", "all", "more", "about", "into", "step", "guide", "course", "ebook", "complete", "build", "start", "make", "which", "their", "have", "has", "or", "an", "at", "not", "who"]);
const FRENCH = new Set(["le", "la", "les", "et", "des", "du", "de", "un", "une", "pour", "avec", "vous", "votre", "vos", "que", "qui", "est", "sont", "dans", "sur", "ce", "cette", "ces", "comment", "pas", "au", "aux", "en", "par", "plus", "tout", "tous", "nous", "notre", "apprendre", "découvre", "découvrez", "guide", "formation", "complet", "complète", "ton", "ta", "tes", "ou", "mais", "ne", "se", "sans", "chez", "ainsi", "afin"]);

/** "en" ou "fr" si le texte est clairement dans cette langue, sinon null (texte trop court, mélangé ou dans une autre langue). */
export function detectTextLanguage(text: string | null | undefined): "en" | "fr" | null {
  if (!text) return null;
  const words = text.toLocaleLowerCase().match(/[\p{L}']+/gu) ?? [];
  if (words.length < 4) return null;
  let en = 0;
  let fr = 0;
  for (const word of words) {
    const bare = word.replace(/^'+|'+$/g, "");
    const afterApostrophe = bare.includes("'") ? bare.split("'").pop() ?? bare : bare;
    if (ENGLISH.has(bare)) en += 1;
    if (FRENCH.has(bare) || FRENCH.has(afterApostrophe)) fr += 1;
    if (/[éèêàùçôîâû]/.test(bare)) fr += 0.5;
  }
  if (en + fr < 3) return null;
  if (en >= fr * 1.5) return "en";
  if (fr >= en * 1.5) return "fr";
  return null;
}
