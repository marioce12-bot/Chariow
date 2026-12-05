/**
 * Continents proposables comme « zone » de ciblage Meta, en plus d'Afrique et d'Europe
 * (groupes natifs de Meta). Pour les autres continents on développe la zone en liste
 * de pays (codes ISO) : c'est fiable, Meta accepte toujours une liste de pays.
 * Pays sous embargo/non ciblables par Meta (Cuba, Iran, Corée du Nord, Syrie) exclus.
 */
export const EXPANDED_CONTINENT_COUNTRIES = {
  asia: ["AF", "AM", "AZ", "BH", "BD", "BT", "BN", "KH", "CN", "CY", "GE", "HK", "IN", "ID", "IQ", "IL", "JP", "JO", "KZ", "KW", "KG", "LA", "LB", "MO", "MY", "MV", "MN", "MM", "NP", "OM", "PK", "PS", "PH", "QA", "SA", "SG", "KR", "LK", "TW", "TJ", "TH", "TL", "TR", "TM", "AE", "UZ", "VN", "YE"],
  america: ["CA", "US", "MX", "BZ", "CR", "SV", "GT", "HN", "NI", "PA", "AG", "BS", "BB", "DM", "DO", "GD", "HT", "JM", "KN", "LC", "VC", "TT", "PR", "AR", "BO", "BR", "CL", "CO", "EC", "GY", "PY", "PE", "SR", "UY", "VE"],
  oceania: ["AU", "NZ", "FJ", "PG", "SB", "VU", "WS", "TO", "KI", "FM", "MH", "PW", "NR", "TV", "NC", "PF", "GU"],
} as const;

export type ExpandedContinent = keyof typeof EXPANDED_CONTINENT_COUNTRIES;

export function isExpandedContinent(value: unknown): value is ExpandedContinent {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(EXPANDED_CONTINENT_COUNTRIES, value);
}

/** Pays à envoyer à Meta pour une liste de zones (vide pour Afrique/Europe, déjà natifs). */
export function expandContinentCountries(groups: readonly string[]): string[] {
  return Array.from(new Set(groups.filter(isExpandedContinent).flatMap((group) => EXPANDED_CONTINENT_COUNTRIES[group])));
}
