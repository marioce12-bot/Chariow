"use client";

import { useEffect, useRef, useState } from "react";
import { X, Search, Globe2, MapPin, Building2, Plus } from "lucide-react";
import { searchCountries, WORLD_COUNTRIES } from "@/lib/geo/countries";
import { metaCountryGroupLabel } from "@/lib/ad-campaigns/geo";
import type { GeoLocation } from "./types";
import { useI18n } from "@/lib/i18n/i18n";

interface LocationSearchInputProps {
  value: GeoLocation[];
  onChange: (locations: GeoLocation[]) => void;
  /** La recherche de villes/régions Meta n'a de sens que pour une campagne Meta
   *  (TikTok ne partage pas les mêmes identifiants de lieu) — sur TikTok, seule
   *  la recherche par pays reste proposée. */
  metaAccountId?: string | null;
  platform: "meta" | "tiktok" | "pinterest";
  /** Les groupes géographiques Meta sont activés dans le lancement manuel, pas dans les Packs. */
  allowCountryGroups?: boolean;
}

interface Suggestion {
  key: string;
  name: string;
  type: "country" | "region" | "city" | "country_group";
  countryCode?: string;
  countryCodes?: string[];
}

const QUICK_COUNTRY_CODES = ["BJ", "TG", "CI", "SN", "CM", "NG", "GH", "FR"];

const TYPE_ICON: Record<Suggestion["type"], typeof Globe2> = {
  country: Globe2,
  region: MapPin,
  city: Building2,
  country_group: Globe2,
};

const COUNTRY_GROUP_SEARCH_TERMS = {
  africa: ["afrique", "africa"],
  europe: ["europe"],
} as const;

/**
 * Widget de recherche d'audience façon Meta Ads Manager : on tape un pays ou
 * une ville, une liste de suggestions apparaît, on clique pour l'ajouter ;
 * chaque lieu sélectionné devient une puce retirable en dessous. Remplace
 * l'ancienne grille figée de 9 pays d'Afrique de l'Ouest.
 *
 * Les pays viennent d'une liste locale (recherche instantanée, aucun réseau).
 * Les villes/régions viennent de l'API de recherche de lieux de Meta
 * (/api/integrations/meta/geo-search), interrogée uniquement si un compte
 * Meta Ads est connecté — sinon (ou sur TikTok) seuls les pays remontent.
 */
export function LocationSearchInput({ value, onChange, metaAccountId, platform, allowCountryGroups = false }: LocationSearchInputProps) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const typeLabel: Record<Suggestion["type"], string> = {
    country: t("wizardExtra.location.country"),
    region: t("wizardExtra.location.region"),
    city: t("wizardExtra.location.city"),
    country_group: en ? "Region" : "Zone",
  };
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [remoteSuggestions, setRemoteSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    if (q.length < 2 || platform !== "meta" || !metaAccountId) {
      setRemoteSuggestions([]);
      return;
    }
    const requestId = ++requestIdRef.current;
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/integrations/meta/geo-search?q=${encodeURIComponent(q)}&account_id=${encodeURIComponent(metaAccountId)}`);
        const data = await res.json().catch(() => ({}));
        if (requestId !== requestIdRef.current) return; // réponse obsolète (une requête plus récente est partie entre-temps)
        setRemoteSuggestions(res.ok && Array.isArray(data.results) ? (data.results as Suggestion[]) : []);
      } catch {
        if (requestId === requestIdRef.current) setRemoteSuggestions([]);
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, metaAccountId, platform]);

  const localCountrySuggestions: Suggestion[] = searchCountries(query, 6).map((c) => ({
    key: c.code,
    name: c.label,
    type: "country",
    countryCode: c.code,
  }));

  const normalizedQuery = query.trim().toLocaleLowerCase("fr-FR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const localCountryGroupSuggestions: Suggestion[] = allowCountryGroups && platform === "meta"
    ? Object.entries(COUNTRY_GROUP_SEARCH_TERMS)
        .filter(([, terms]) => terms.some((term) => term.includes(normalizedQuery) || normalizedQuery.includes(term)))
        .map(([key, terms]) => ({ key, name: metaCountryGroupLabel(key, locale) ?? terms[0], type: "country_group" as const, countryCodes: [] }))
    : [];

  // Les groupes et pays locaux d'abord (recherche instantanée), puis les régions/villes
  // Meta ; on retire les doublons (une ville dont le nom matche aussi un pays).
  const selectedKeys = new Set(value.map((l) => l.key));
  const suggestions = [...localCountryGroupSuggestions, ...localCountrySuggestions, ...remoteSuggestions]
    .filter((s, i, arr) => arr.findIndex((o) => o.key === s.key) === i)
    .filter((s) => !selectedKeys.has(s.key));

  const addLocation = (s: Suggestion) => {
    const location: GeoLocation = s.type === "country_group"
      ? { key: s.key, name: s.name, type: s.type, countryCodes: s.countryCodes ?? [] }
      : { key: s.key, name: s.name, type: s.type, countryCode: s.countryCode ?? "" };
    onChange([...value, location]);
    setQuery("");
    setRemoteSuggestions([]);
  };

  const removeLocation = (key: string) => {
    const next = value.filter((l) => l.key !== key);
    onChange(next);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={t("wizardExtra.location.search")}
          className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400"
        />
      </div>

      {open && query.trim().length > 0 && (
        <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-100 bg-white shadow-lg">
          {suggestions.length === 0 && !loading && (
            <p className="px-3 py-2.5 text-sm text-gray-400">{en ? `No results for “${query}”` : `Aucun résultat pour « ${query} »`}</p>
          )}
          {suggestions.map((s) => {
            const Icon = TYPE_ICON[s.type];
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => addLocation(s)}
                className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-gray-700 hover:bg-[#EEF2FF]"
              >
                <Icon className="h-4 w-4 shrink-0 text-[#6366F1]" />
                <span className="flex-1 truncate">{s.name}</span>
                <span className="shrink-0 text-xs text-gray-400">{typeLabel[s.type]}</span>
              </button>
            );
          })}
          {loading && (
            <p className="border-t border-gray-50 px-3 py-2 text-xs text-gray-400">{t("wizardExtra.location.searching")}</p>
          )}
        </div>
      )}

      {value.length === 0 ? (
        <div className="mt-2.5 rounded-lg border border-dashed border-[#6366F1] bg-[#EEF2FF]/60 p-3" role="status">
          <p className="text-sm font-semibold text-[#3730A3]">{en ? "No country selected yet" : "Aucun pays sélectionné pour l’instant"}</p>
          <p className="mt-0.5 text-xs text-[#4F46E5]">{en ? "Type a country name above, then click it in the list to add it. Or tap one below:" : "Tape le nom d’un pays ci-dessus, puis clique dessus dans la liste pour l’ajouter. Ou touche un pays ci-dessous :"}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {QUICK_COUNTRY_CODES.map((code) => {
              const label = WORLD_COUNTRIES.find((c) => c.code === code)?.label ?? code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => addLocation({ key: code, name: label, type: "country", countryCode: code })}
                  className="flex items-center gap-1 rounded-full border border-[#C7D2FE] bg-white px-3 py-1 text-xs font-medium text-[#3730A3] hover:border-[#6366F1] hover:bg-[#EEF2FF]"
                >
                  <Plus className="h-3 w-3" /> {label}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-gray-400">{en ? "Click the search results to add more places. Tap ✕ on a tag to remove it." : "Clique sur les résultats de recherche pour ajouter d’autres lieux. Touche ✕ sur une puce pour la retirer."}</p>
      )}

      <div className="mt-2.5 flex flex-wrap gap-2">
        {value.map((loc) => {
          const Icon = TYPE_ICON[loc.type];
          const locationName = loc.type === "country_group" ? metaCountryGroupLabel(loc.key, locale) ?? loc.name : loc.name;
          return (
            <span
              key={loc.key}
              className="flex items-center gap-1.5 rounded-full border border-[#6366F1] bg-[#EEF2FF] px-3 py-1 text-xs font-medium text-[#3730A3]"
            >
              <Icon className="h-3 w-3" />
              {locationName}
              <button
                type="button"
                onClick={() => removeLocation(loc.key)}
                aria-label={t("wizardExtra.location.remove", { name: locationName })}
                className="ml-0.5 rounded-full p-0.5 hover:bg-[#C7D2FE]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
      </div>
      {platform === "tiktok" && (
        <p className="mt-1.5 text-[11px] text-gray-400">
          {t("wizardExtra.location.tiktokHint")}
        </p>
      )}
    </div>
  );
}
