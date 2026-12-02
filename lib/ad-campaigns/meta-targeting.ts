export type MetaGenderTarget = "male" | "female";

export interface MetaInterestTarget {
  id: string;
  name: string;
}

/** Langue d’interface ciblée (identifiant « locale » du ciblage Meta, ex. 9 = Français (France)). */
export interface MetaLocaleTarget {
  key: number;
  name: string;
}

export interface MetaAudienceTargeting {
  gender: MetaGenderTarget | null;
  interests: MetaInterestTarget[];
  /** Absent ou vide = toutes les langues. */
  locales?: MetaLocaleTarget[];
}

const MAX_INTERESTS = 10;
const MAX_LOCALES = 10;

/** Normalize labels the same way exact Meta interest matching has historically done. */
export function normalizeInterestLabel(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const INTEREST_STOPWORDS = new Set(["de", "des", "du", "la", "le", "les", "l", "d", "et", "au", "aux", "avec", "son", "sa", "ses", "pour", "en", "un", "une"]);

/** Remove one final parenthetical disambiguation suffix, if present. */
export function stripInterestDisambiguation(name: string): string {
  return name.replace(/\s*\([^()]*\)\s*$/, "").trim();
}

export type MetaInterestConfidence = "exact" | "base" | "close";
export type MetaInterestCandidate = { id: string; name: string; audienceSize?: number };

/** Select an exact, base-equivalent, or safely related Meta interest. */
export function pickBestMetaInterest(
  label: string,
  candidates: MetaInterestCandidate[],
): { interest: MetaInterestCandidate; confidence: MetaInterestConfidence } | null {
  const labelNormalized = normalizeInterestLabel(label);
  const exact = candidates.find((candidate) => normalizeInterestLabel(candidate.name) === labelNormalized);
  if (exact) return { interest: exact, confidence: "exact" };

  const prepared = candidates.map((interest) => ({
    interest,
    base: normalizeInterestLabel(stripInterestDisambiguation(interest.name)),
    audienceSize: interest.audienceSize ?? 0,
  }));
  const baseMatches = prepared.filter(({ base }) => base === labelNormalized);
  if (baseMatches.length) {
    baseMatches.sort((a, b) => b.audienceSize - a.audienceSize || a.interest.name.length - b.interest.name.length || a.interest.name.localeCompare(b.interest.name));
    return { interest: baseMatches[0].interest, confidence: "base" };
  }

  const labelWords = labelNormalized.split(/\s+/).filter(Boolean);
  const closeMatches = prepared.filter(({ base }) => {
    const baseWords = base.split(/\s+/).filter(Boolean);
    if (base.length < 5 || !baseWords.length || baseWords.length > labelWords.length) return false;
    return labelWords.some((_, index) => baseWords.every((word, offset) => labelWords[index + offset] === word));
  });
  if (!closeMatches.length) return null;
  closeMatches.sort((a, b) => b.base.length - a.base.length || b.audienceSize - a.audienceSize ||
    sharedParentheticalWords(b.interest.name, labelNormalized) - sharedParentheticalWords(a.interest.name, labelNormalized) ||
    a.interest.name.localeCompare(b.interest.name));
  return { interest: closeMatches[0].interest, confidence: "close" };
}

function sharedParentheticalWords(name: string, labelNormalized: string): number {
  const labelWords = new Set(labelNormalized.split(/\s+/));
  const parenthetical = name.match(/\(([^()]*)\)\s*$/)?.[1] ?? "";
  return Array.from(new Set(normalizeInterestLabel(parenthetical).split(/\s+/).filter((word) => word.length >= 4 && labelWords.has(word)))).length;
}

/** Generate the full search phrase followed by up to three useful words. */
export function buildInterestSearchQueries(label: string): string[] {
  if (normalizeInterestLabel(label).length < 2) return [];
  const queries = [label];
  const seen = new Set([normalizeInterestLabel(label)]);
  for (const token of label.split(/[^\p{L}\p{N}]+/u)) {
    const normalizedToken = normalizeInterestLabel(token);
    if (token.length < 4 || normalizedToken.length < 4 || INTEREST_STOPWORDS.has(normalizedToken) || seen.has(normalizedToken)) continue;
    seen.add(normalizedToken);
    queries.push(token);
    if (queries.length === 4) break;
  }
  return queries;
}

/** Rank Meta candidates by label relevance, audience size, and name. */
export function rankMetaInterestCandidates(
  label: string,
  candidates: Array<{ id: string; name: string; audienceSize?: number }>,
  limit = 5,
): MetaInterestTarget[] {
  const labelNormalized = normalizeInterestLabel(label);
  if (labelNormalized.length < 2) return [];
  const significantWords = new Set(labelNormalized.split(/\s+/).filter((word) => word.length >= 4 && !INTEREST_STOPWORDS.has(word)));
  const seen = new Set<string>();
  return candidates.flatMap((candidate) => {
    if (seen.has(candidate.id)) return [];
    const scoreName = (name: string) => {
      const normalized = normalizeInterestLabel(name);
      const words = new Set(normalized.split(/\s+/).filter((word) => word.length >= 4 && !INTEREST_STOPWORDS.has(word)));
      return normalized === labelNormalized ? 3 : normalized.includes(labelNormalized) || labelNormalized.includes(normalized) ? 2 :
        Array.from(significantWords).some((word) => words.has(word)) ? 1 : 0;
    };
    const score = Math.max(scoreName(candidate.name), scoreName(stripInterestDisambiguation(candidate.name)));
    if (!score) return [];
    seen.add(candidate.id);
    return [{ candidate: { id: candidate.id, name: candidate.name }, score, audienceSize: candidate.audienceSize ?? 0 }];
  }).sort((a, b) => b.score - a.score || b.audienceSize - a.audienceSize || a.candidate.name.localeCompare(b.candidate.name))
    .slice(0, Math.max(0, limit)).map(({ candidate }) => candidate);
}

/** Accepte uniquement les identifiants d’intérêts renvoyés par Meta et les deux
 * choix de genre exposés par le ciblage publicitaire Meta. Valeurs absentes =
 * aucun filtre de genre ou d’intérêt. */
export function sanitizeMetaTargeting(value: unknown): MetaAudienceTargeting | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const gender = input.gender === "male" || input.gender === "female" ? input.gender : null;
  const seen = new Set<string>();
  const interests = Array.isArray(input.interests)
    ? input.interests.flatMap((item): MetaInterestTarget[] => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return [];
        const candidate = item as Record<string, unknown>;
        const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
        const name = typeof candidate.name === "string" ? candidate.name.trim().slice(0, 100) : "";
        if (!/^\d{1,30}$/.test(id) || !name || seen.has(id)) return [];
        seen.add(id);
        return [{ id, name }];
      }).slice(0, MAX_INTERESTS)
    : [];
  const seenLocales = new Set<number>();
  const locales = Array.isArray(input.locales)
    ? input.locales.flatMap((item): MetaLocaleTarget[] => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return [];
        const candidate = item as Record<string, unknown>;
        const key = typeof candidate.key === "number" ? candidate.key : typeof candidate.key === "string" && /^\d{1,9}$/.test(candidate.key.trim()) ? Number(candidate.key) : NaN;
        const name = typeof candidate.name === "string" ? candidate.name.trim().slice(0, 100) : "";
        if (!Number.isInteger(key) || key <= 0 || !name || seenLocales.has(key)) return [];
        seenLocales.add(key);
        return [{ key, name }];
      }).slice(0, MAX_LOCALES)
    : [];
  // « locales » n’apparaît que s’il y a au moins une langue choisie : sans lui, la campagne cible toutes les langues.
  return locales.length ? { gender, interests, locales } : { gender, interests };
}

/** Langues proposées en raccourci : `term` est le nom utilisé par Meta pour la recherche de langues. */
export const META_LANGUAGE_SHORTCUTS = [
  { term: "English", fr: "Anglais", en: "English" },
  { term: "French", fr: "Français", en: "French" },
  { term: "Spanish", fr: "Espagnol", en: "Spanish" },
  { term: "Portuguese", fr: "Portugais", en: "Portuguese" },
  { term: "Arabic", fr: "Arabe", en: "Arabic" },
] as const;

function foldLanguageText(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
}

/** Autres noms courants → nom utilisé par Meta pour la recherche de langues (Meta cherche en anglais). */
const LANGUAGE_ALIASES: Record<string, string> = {
  allemand: "German", german: "German", deutsch: "German",
  italien: "Italian", italian: "Italian",
  swahili: "Swahili", kiswahili: "Swahili",
  chinois: "Chinese", chinese: "Chinese",
  russe: "Russian", russian: "Russian",
  turc: "Turkish", turkish: "Turkish",
  neerlandais: "Dutch", dutch: "Dutch",
  hindi: "Hindi",
};

/** Terme à envoyer à Meta : « français » → « French », « espagnol » → « Spanish », etc. Sinon le texte tapé. */
export function metaLanguageSearchTerm(query: string): string {
  const folded = foldLanguageText(query);
  for (const shortcut of META_LANGUAGE_SHORTCUTS) {
    if (folded === foldLanguageText(shortcut.fr) || folded === foldLanguageText(shortcut.en) || folded === foldLanguageText(shortcut.term)) return shortcut.term;
  }
  return LANGUAGE_ALIASES[folded] ?? query.trim();
}

/** Toutes les variantes d’une langue renvoyées par Meta (ex. English (US), English (UK)), sans doublon ni langue déjà choisie.
 *  Accepte les noms en anglais comme en français (« French (France) » ou « Français (France) »), sans tenir compte des accents. */
export function pickLocalesForLanguage(term: string, results: MetaLocaleTarget[], alreadySelected: MetaLocaleTarget[] = [], limit = MAX_LOCALES): MetaLocaleTarget[] {
  const canonical = metaLanguageSearchTerm(term);
  const shortcut = META_LANGUAGE_SHORTCUTS.find((item) => item.term === canonical);
  const prefixes = Array.from(new Set([canonical, term, shortcut?.fr, shortcut?.en].filter((value): value is string => Boolean(value && value.trim())).map(foldLanguageText)));
  if (!prefixes.length) return [];
  const taken = new Set(alreadySelected.map(({ key }) => key));
  const room = Math.max(0, limit - alreadySelected.length);
  const fresh = results
    .filter(({ key, name }) => !taken.has(key) && name.trim())
    .filter((locale, index, all) => all.findIndex(({ key }) => key === locale.key) === index);
  const byPrefix = fresh.filter(({ name }) => prefixes.some((prefix) => foldLanguageText(name).startsWith(prefix)));
  // Repli : un nom qui contient la langue (ex. « Pidgin English ») plutôt que de ne rien ajouter.
  const matches = byPrefix.length ? byPrefix : fresh.filter(({ name }) => prefixes.some((prefix) => foldLanguageText(name).includes(prefix)));
  return matches.slice(0, room);
}

/** Le chat conserve les libellés en langage naturel. On les convertit en choix
 * Meta exacts avant toute création de campagne; aucun intérêt ambigu n’est
 * sélectionné silencieusement. */
export function resolveExactMetaInterests(
  requested: string[],
  available: MetaInterestTarget[],
): { resolved: MetaInterestTarget[]; missing: string[] } {
  const uniqueRequested = Array.from(new Set(requested.map((name) => name.trim()).filter(Boolean))).slice(0, MAX_INTERESTS);
  const resolved: MetaInterestTarget[] = [];
  const missing: string[] = [];
  for (const name of uniqueRequested) {
    const match = available.find((option) => normalizeInterestLabel(option.name) === normalizeInterestLabel(name));
    if (match) resolved.push(match);
    else missing.push(name);
  }
  return { resolved, missing };
}

/** Convertit les choix UI en champs reconnus dans l’objet targeting de Meta. */
export function buildMetaAudienceFields(value: Partial<MetaAudienceTargeting>): Record<string, unknown> {
  const normalized = sanitizeMetaTargeting(value) ?? { gender: null, interests: [] };
  const targeting: Record<string, unknown> = {};
  if (normalized.gender === "male") targeting.genders = [1];
  if (normalized.gender === "female") targeting.genders = [2];
  if (normalized.interests.length) {
    targeting.flexible_spec = [{ interests: normalized.interests.map(({ id, name }) => ({ id, name })) }];
  }
  if (normalized.locales?.length) targeting.locales = normalized.locales.map(({ key }) => key);
  return targeting;
}
