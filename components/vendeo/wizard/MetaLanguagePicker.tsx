"use client";

import { useEffect, useState } from "react";
import { META_LANGUAGE_SHORTCUTS, pickLocalesForLanguage, type MetaLocaleTarget } from "@/lib/ad-campaigns/meta-targeting";
import { useI18n } from "@/lib/i18n/i18n";

interface MetaLanguagePickerProps {
  accountId: string | null | undefined;
  value: MetaLocaleTarget[];
  onChange: (locales: MetaLocaleTarget[]) => void;
  enabled?: boolean;
}

/** Choix facultatif des langues Meta (partagé entre le wizard simple et celui des variantes). */
export function MetaLanguagePicker({ accountId, value, onChange, enabled = true }: MetaLanguagePickerProps) {
  const { locale } = useI18n();
  const en = locale === "en";
  const selectedLocales = value ?? [];
  const [localeQuery, setLocaleQuery] = useState("");
  const [localeResults, setLocaleResults] = useState<MetaLocaleTarget[]>([]);
  const [localeLoading, setLocaleLoading] = useState(false);

  useEffect(() => {
    const query = localeQuery.trim();
    if (!enabled || query.length < 2 || !accountId) {
      setLocaleResults([]);
      setLocaleLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLocaleLoading(true);
      const params = new URLSearchParams({ q: query, account_id: accountId! });
      fetch(`/api/integrations/meta/locale-search?${params}`, { signal: controller.signal })
        .then((response) => response.ok ? response.json() : { results: [] })
        .then((data) => setLocaleResults(Array.isArray(data.results) ? data.results : []))
        .catch(() => { if (!controller.signal.aborted) setLocaleResults([]); })
        .finally(() => { if (!controller.signal.aborted) setLocaleLoading(false); });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [localeQuery, accountId, enabled]);

  const addLocale = (option: MetaLocaleTarget) => {
    if (selectedLocales.some((locale) => locale.key === option.key) || selectedLocales.length >= 10) return;
    onChange([...selectedLocales, { key: option.key, name: option.name }]);
    setLocaleQuery("");
    setLocaleResults([]);
  };
  const [groupLoading, setGroupLoading] = useState<string | null>(null);
  const [groupMessage, setGroupMessage] = useState("");
  // Un clic ajoute toutes les variantes de la langue proposées par Meta (ex. English (US) et English (UK)).
  const addLanguageGroup = async (term: string) => {
    if (!accountId || groupLoading) return;
    setGroupLoading(term);
    setGroupMessage("");
    try {
      const params = new URLSearchParams({ q: term, account_id: accountId });
      const response = await fetch(`/api/integrations/meta/locale-search?${params}`);
      const data = response.ok ? await response.json() : { results: [] };
      const results: MetaLocaleTarget[] = Array.isArray(data.results) ? data.results : [];
      const additions = pickLocalesForLanguage(term, results, selectedLocales);
      if (additions.length) onChange([...selectedLocales, ...additions]);
      else setGroupMessage(en ? "No new variants found for this language." : "Aucune nouvelle variante trouvée pour cette langue.");
    } catch {
      setGroupMessage(en ? "Language search is unavailable. Try again." : "Recherche de langues indisponible. Réessaie.");
    } finally {
      setGroupLoading(null);
    }
  };
  const removeLocale = (key: number) => onChange(selectedLocales.filter((locale) => locale.key !== key));

  return (
          <div>
            <label htmlFor="meta-locale-search" className="mb-1.5 block text-sm font-semibold text-gray-700">
              {en ? "Languages (optional)" : "Langues (facultatif)"}
            </label>
            <p className="mb-2 text-xs text-gray-500">
              {en ? "Only show your ad to people whose Facebook/Instagram language matches. One click on a language adds all its variants; you can remove some. Leave empty to reach everyone: this does not translate your ad." : "Montre ta publicité uniquement aux personnes dont la langue de Facebook/Instagram correspond. Un clic sur une langue ajoute toutes ses variantes ; tu peux en retirer. Laisse vide pour toucher tout le monde : cela ne traduit pas ta publicité."}
            </p>
            <div className="mb-2 flex flex-wrap gap-2">
              {META_LANGUAGE_SHORTCUTS.map(({ term, fr, en: enLabel }) => (
                <button key={term} type="button" onClick={() => void addLanguageGroup(term)} disabled={!accountId || groupLoading !== null} className="rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-medium text-gray-700 hover:border-indigo-300 hover:bg-indigo-50 disabled:opacity-50">
                  {groupLoading === term ? (en ? "Adding…" : "Ajout…") : `+ ${en ? enLabel : fr}`}
                </button>
              ))}
            </div>
            {groupMessage ? <p className="mb-2 text-xs text-gray-500" role="status">{groupMessage}</p> : null}
            <input
              id="meta-locale-search"
              type="search"
              value={localeQuery}
              onChange={(event) => setLocaleQuery(event.target.value)}
              placeholder={en ? "Search a language" : "Rechercher une langue"}
              autoComplete="off"
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400"
              disabled={!accountId}
            />
            {!accountId ? <p className="mt-1 text-xs text-gray-500">{en ? "Select a Meta ad account to search languages." : "Sélectionne un compte Meta Ads pour rechercher les langues disponibles."}</p> : null}
            {localeQuery.trim().length >= 2 ? (
              <div className="mt-2 overflow-hidden rounded-lg border border-gray-200 bg-white" role="listbox" aria-label={en ? "Meta language suggestions" : "Suggestions de langues Meta"}>
                {localeLoading ? <p className="px-3 py-2 text-sm text-gray-500">{en ? "Searching Meta…" : "Recherche auprès de Meta…"}</p> : null}
                {!localeLoading && localeResults.length === 0 ? <p className="px-3 py-2 text-sm text-gray-500">{en ? "No languages found." : "Aucune langue trouvée."}</p> : null}
                {!localeLoading ? localeResults.filter((option) => !selectedLocales.some((selected) => selected.key === option.key)).map((option) => (
                  <button key={option.key} type="button" role="option" aria-selected="false" onClick={() => addLocale(option)} disabled={selectedLocales.length >= 10} className="block w-full border-b border-gray-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-indigo-50 disabled:opacity-50">
                    {option.name}
                  </button>
                )) : null}
              </div>
            ) : null}
            {selectedLocales.length ? (
              <div className="mt-2 flex flex-wrap gap-2" aria-label={en ? "Selected languages" : "Langues sélectionnées"}>
                {selectedLocales.map((locale) => (
                  <span key={locale.key} className="inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800">
                    {locale.name}
                    <button type="button" onClick={() => removeLocale(locale.key)} aria-label={`${en ? "Remove" : "Retirer"} ${locale.name}`} className="font-bold">×</button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
  );
}
