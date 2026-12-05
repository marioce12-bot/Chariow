import { isExpandedContinent } from "@/lib/geo/continents";

/** Zones proposées : Afrique/Europe (groupes natifs Meta) + continents développés en pays. */
export const META_COUNTRY_GROUPS = ["africa", "europe", "asia", "america", "oceania"] as const;
export type MetaCountryGroup = (typeof META_COUNTRY_GROUPS)[number];

export function isMetaCountryGroup(value: unknown): value is MetaCountryGroup {
  return value === "africa" || value === "europe" || isExpandedContinent(value);
}

export function metaCountryGroupLabel(group: string, locale: string): string | null {
  if (group === "africa") return locale === "en" ? "Africa" : "Afrique";
  if (group === "europe") return "Europe";
  if (group === "asia") return locale === "en" ? "Asia" : "Asie";
  if (group === "america") return locale === "en" ? "Americas" : "Amérique";
  if (group === "oceania") return locale === "en" ? "Oceania" : "Océanie";
  return null;
}

export function formatGeoTargetingSummary(
  countryGroups: string[] | null | undefined,
  countries: string[] | null | undefined,
  locale: string,
): string {
  const groupLabels = (countryGroups ?? [])
    .map((group) => metaCountryGroupLabel(group, locale))
    .filter((label): label is string => label !== null);
  return groupLabels.join(", ") || (countries ?? []).join(", ") || (locale === "en" ? "Not specified" : "Non renseignée");
}

export interface GeoTargetingInput {
  countries: string[];
  country_groups?: string[];
  regions: { key: string; name: string }[];
  cities: { key: string; name: string; radius: number; distance_unit: string }[];
}

/** Ne garde que des champs bien formés — un payload malformé (ou absent) est
 *  silencieusement ignoré plutôt que de faire échouer la création du brouillon :
 *  `countries` (déjà validé séparément) reste dans tous les cas la donnée de
 *  secours utilisée par TikTok et par le lancement Meta. */
export function sanitizeGeoTargeting(input: unknown): GeoTargetingInput | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const regions = Array.isArray(raw.regions)
    ? raw.regions.filter((r): r is { key: string; name: string } => !!r && typeof (r as any).key === "string" && typeof (r as any).name === "string")
    : [];
  const cities = Array.isArray(raw.cities)
    ? raw.cities.filter((c): c is { key: string; name: string; radius: number; distance_unit: string } => !!c && typeof (c as any).key === "string" && typeof (c as any).name === "string")
        .map((c) => ({ key: c.key, name: c.name, radius: Number((c as any).radius) > 0 ? Number((c as any).radius) : 25, distance_unit: typeof (c as any).distance_unit === "string" ? (c as any).distance_unit : "mile" }))
    : [];
  const countries = Array.isArray(raw.countries) ? raw.countries.filter((c): c is string => typeof c === "string") : [];
  const countryGroups = Array.isArray(raw.country_groups) ? raw.country_groups.filter(isMetaCountryGroup) : [];
  if (!regions.length && !cities.length && !countries.length && !countryGroups.length) return null;
  return { countries, ...(countryGroups.length ? { country_groups: countryGroups } : {}), regions, cities };
}
