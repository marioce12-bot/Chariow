"use client";

import { localizeSystemMessage } from "@/lib/i18n/system-messages";
import { useState } from "react";
import { buildGeoTargeting, buildMetaTargeting } from "./types";
import type { WizardState } from "./types";
import { useI18n } from "@/lib/i18n/i18n";
import { CONTINUOUS_REFERENCE_DAYS, MAX_SCHEDULE_DAYS, MIN_SCHEDULE_LEAD_MINUTES, localInputToIso } from "@/lib/ad-campaigns/schedule";

interface StepProps {
  state: WizardState;
  patch: (p: Partial<WizardState>) => void;
  onNext: () => void;
  onBack: () => void;
  /** Création d'une nouvelle campagne : l'étape suivante l'envoie directement à la plateforme. */
  launchesDirectly?: boolean;
}

/** Étape 4/5 — Budget et durée de la campagne.
 *
 * Cette étape ne simule pas la diffusion et n'affiche aucune portée ou
 * impression probable. Elle enregistre la campagne réelle ; lors d'une création,
 * l'étape suivante l'envoie directement à la plateforme (voir Step5Payment, autoLaunch).
 */
/**
 * Champ numérique sans « 0 » parasite : on garde le texte saisi et on retire les zéros de tête
 * (un champ vidé puis retapé donnait « 010 »). Le nombre n'est remonté que s'il est valide.
 */
function NumberField({ value, onValue, decimal, ...rest }: { value: number; onValue: (value: number) => void; decimal?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "inputMode">) {
  const [text, setText] = useState(Number.isFinite(value) && value > 0 ? String(value) : "");
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    if (Number(text) !== value) setText(Number.isFinite(value) && value > 0 ? String(value) : "");
  }
  return (
    <input
      {...rest}
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      value={text}
      onChange={(event) => {
        let next = event.target.value.replace(",", ".").replace(decimal ? /[^0-9.]/g : /[^0-9]/g, "");
        if (decimal) { const [head, ...tail] = next.split("."); next = tail.length ? `${head}.${tail.join("")}` : head; }
        next = next.replace(/^0+(?=\d)/, "");
        setText(next);
        const parsed = next === "" || next === "." ? 0 : Number(next);
        if (Number.isFinite(parsed)) { setLastValue(parsed); onValue(parsed); }
      }}
    />
  );
}

export function Step4Budget({ state, patch, onNext, onBack, launchesDirectly = false }: StepProps) {
  const { locale } = useI18n();
  const en = locale === "en";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editing = Boolean(state.editingCampaignId);

  const discardDraft = () => {
    // En mode modification, la campagne existante est mise à jour (PATCH) à la
    // fin de l'étape : on ne la supprime jamais quand le budget change.
    if (editing || !state.campaignId) return;
    const staleCampaignId = state.campaignId;
    patch({ campaignId: null });
    fetch(`/api/ad-campaigns?id=${staleCampaignId}`, { method: "DELETE" }).catch(() => {});
  };

  const updateDailyBudget = (value: number) => {
    discardDraft();
    patch({ dailyBudget: value });
  };

  const updateDurationDays = (value: number) => {
    discardDraft();
    patch({ durationDays: value });
  };

  // Lancement programmé et diffusion continue : Meta uniquement (TikTok et Pinterest gardent début immédiat + durée fixe).
  const isMeta = state.platform === "meta";
  const scheduled = isMeta && state.startMode === "scheduled";
  const continuous = isMeta && state.continuous;
  const startIso = scheduled ? localInputToIso(state.startAt) : null;
  const startError = !scheduled ? null
    : !startIso ? (en ? "Choose a start date and time." : "Choisis une date et une heure de lancement.")
    : new Date(startIso).getTime() < Date.now() + MIN_SCHEDULE_LEAD_MINUTES * 60_000 ? (en ? `The start must be at least ${MIN_SCHEDULE_LEAD_MINUTES} minutes from now.` : `Le lancement doit être dans au moins ${MIN_SCHEDULE_LEAD_MINUTES} minutes.`)
    : new Date(startIso).getTime() > Date.now() + MAX_SCHEDULE_DAYS * 86_400_000 ? (en ? `The start cannot be more than ${MAX_SCHEDULE_DAYS} days away.` : `Le lancement ne peut pas dépasser ${MAX_SCHEDULE_DAYS} jours.`)
    : null;
  const updateStartMode = (startMode: "now" | "scheduled") => {
    discardDraft();
    patch({ startMode, ...(startMode === "now" ? { startAt: "" } : {}) });
  };
  const updateStartAt = (startAt: string) => {
    discardDraft();
    patch({ startAt });
  };
  const updateContinuous = (value: boolean) => {
    discardDraft();
    patch({ continuous: value });
  };
  const scheduleFields = { start_at: startIso, is_continuous: continuous };
  // En diffusion continue la durée n'est qu'une référence : jamais 0 ni vide dans ce qui est envoyé.
  const durationToSend = continuous && !(Number.isInteger(state.durationDays) && state.durationDays >= 1 && state.durationDays <= 90) ? CONTINUOUS_REFERENCE_DAYS : state.durationDays;

  const createDraft = async () => {
    if (startError) { setError(startError); return; }
    if (state.campaignId && !editing) {
      onNext();
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (editing && state.editingCampaignId) {
        const res = await fetch(`/api/ad-campaigns/${state.editingCampaignId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            product_id: state.product?.id,
            product_name: state.product?.name,
            ad_set_name: state.adSetName,
            ad_name: state.adName,
            title: state.title,
            ad_text: state.adText,
            destination_url: state.destinationUrl,
            media_url: state.mediaUrl,
            ...(state.carouselUrls.length || state.carouselSaved ? { carousel_urls: state.carouselUrls } : {}),
            countries: state.countries,
            geo_targeting: buildGeoTargeting(state.locations),
            meta_targeting: state.platform === "meta" ? buildMetaTargeting(state) : null,
            min_age: state.minAge,
            max_age: state.maxAge,
            daily_budget: state.dailyBudget,
            duration_days: durationToSend,
            ...scheduleFields,
            meta_ad_account_id: state.metaAdAccountId,
            meta_page_id: state.metaPageId,
            call_to_action: state.callToAction,
            advantage_creative: state.advantageCreative,
            advantage_audience: state.advantageAudience,
            tiktok_ad_account_id: state.tiktokAdAccountId,
            pinterest_ad_account_id: state.pinterestAdAccountId,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || (en ? "Unable to save your changes" : "Impossible d'enregistrer tes modifications"));
        onNext();
        return;
      }

      const draftRes = await fetch("/api/ad-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_id: state.storeId,
          product_id: state.product?.id,
          product_name: state.product?.name,
          platform: state.platform,
          objective: state.objective,
          ad_set_name: state.adSetName,
          ad_name: state.adName,
          text: state.adText,
          title: state.title,
          link: state.destinationUrl,
          media_url: state.mediaUrl,
          ...(state.carouselUrls.length || state.carouselSaved ? { carousel_urls: state.carouselUrls } : {}),
          countries: state.countries.join(","),
          geo_targeting: buildGeoTargeting(state.locations),
          meta_targeting: state.platform === "meta" ? buildMetaTargeting(state) : null,
          minAge: state.minAge,
          maxAge: state.maxAge,
          daily_budget: state.dailyBudget,
          duration_days: durationToSend,
          ...scheduleFields,
          meta_ad_account_id: state.metaAdAccountId,
          meta_page_id: state.metaPageId,
          call_to_action: state.callToAction,
          advantage_creative: state.advantageCreative,
          advantage_audience: state.advantageAudience,
          tiktok_ad_account_id: state.tiktokAdAccountId,
          pinterest_ad_account_id: state.pinterestAdAccountId,
        }),
      });
      const draftData = await draftRes.json();
      if (!draftRes.ok) throw new Error(draftData?.error || (en ? "Unable to create the campaign draft" : "Impossible de créer le brouillon"));
      patch({ campaignId: draftData.campaign.id });
      onNext();
    } catch (e) {
      setError(e instanceof Error ? e.message : en ? "Unknown error" : "Erreur inconnue");
    } finally {
      setLoading(false);
    }
  };

  // Le parcours parent indique si l'étape suivante envoie la campagne à la plateforme (nouvelle campagne, ou modification suivie d'un lancement).
  const directLaunch = launchesDirectly;

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-1.5 block text-sm font-semibold text-gray-700">
          {en ? "Daily budget ($)" : "Budget quotidien ($)"}
        </label>
        <NumberField
          decimal
          value={state.dailyBudget}
          onValue={updateDailyBudget}
          placeholder="5"
          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400"
        />
      </div>

      {isMeta ? (
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-semibold text-gray-700">{en ? "Start" : "Lancement"}</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {([
              { value: "now", label: en ? "Launch now" : "Lancer maintenant", hint: en ? "Starts as soon as Meta approves the ad." : "Démarre dès que Meta valide la pub." },
              { value: "scheduled", label: en ? "Schedule" : "Programmer", hint: en ? "Pick a date and time." : "Choisis une date et une heure." },
            ] as const).map((option) => (
              <label key={option.value} className={`flex cursor-pointer items-start gap-2 rounded-lg border bg-white px-3 py-2 text-sm ${state.startMode === option.value ? "border-indigo-500 ring-1 ring-indigo-200" : "border-gray-200"}`}>
                <input type="radio" name="campaign-start-mode" className="mt-1" checked={state.startMode === option.value} onChange={() => updateStartMode(option.value)} />
                <span><span className="block font-medium text-gray-900">{option.label}</span><span className="block text-xs text-gray-500">{option.hint}</span></span>
              </label>
            ))}
          </div>
          {scheduled ? (
            <div>
              <label htmlFor="campaign-start-at" className="mb-1.5 block text-xs font-semibold text-gray-700">{en ? "Start date and time (your local time)" : "Date et heure de début (ton heure locale)"}</label>
              <input
                id="campaign-start-at"
                type="datetime-local"
                value={state.startAt}
                min={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000 + MIN_SCHEDULE_LEAD_MINUTES * 60_000).toISOString().slice(0, 16)}
                onChange={(e) => updateStartAt(e.target.value)}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900"
              />
              {startError ? <p className="mt-1 text-xs text-[#991B1B]">{startError}</p> : null}
            </div>
          ) : null}
        </fieldset>
      ) : null}

      <div>
        <label className="mb-1.5 block text-sm font-semibold text-gray-700">
          {en ? "Duration (days)" : "Durée (jours)"}
        </label>
        <NumberField
          data-field="duration"
          value={continuous ? 0 : state.durationDays}
          placeholder={continuous ? (en ? "No end date" : "Sans fin") : undefined}
          onValue={updateDurationDays}
          disabled={continuous}
          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400"
        />
      </div>

      {isMeta ? (
        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-3">
          <input type="checkbox" checked={state.continuous} onChange={(e) => updateContinuous(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="block text-sm font-semibold text-gray-700">{en ? "Run continuously (no end date)" : "Diffusion continue (sans date de fin)"}</span>
            <span className="block text-xs text-gray-500">
              {continuous
                ? (en ? "The ad keeps running every day at your daily budget until you pause or stop it in Vendeo or Meta. Keep an eye on your spending." : "La pub continue chaque jour à ton budget quotidien jusqu'à ce que tu la mettes en pause ou l'arrêtes dans Vendeo ou Meta. Surveille tes dépenses.")
                : (en ? "Off: the ad stops automatically at the end of the duration above." : "Désactivée : la pub s'arrête automatiquement à la fin de la durée ci-dessus.")}
            </span>
          </span>
        </label>
      ) : null}

      <p className="text-xs text-gray-500">
        {directLaunch && scheduled
          ? (en
            ? "When you press Schedule, the campaign is created and sent to the ad platform now, and starts delivering at the date you chose. The platform bills the budget directly to your ad account."
            : "Quand tu appuies sur Programmer, la campagne est créée puis envoyée à la plateforme publicitaire maintenant, et commence à diffuser à la date choisie. La plateforme facture le budget directement sur ton compte publicitaire.")
          : directLaunch
          ? (en
            ? "When you press Launch, the campaign is created and sent straight to the ad platform. The platform bills the budget directly to your ad account, and may take a little time to review the ad."
            : "Quand tu appuies sur Lancer, la campagne est créée puis envoyée directement à la plateforme publicitaire. La plateforme facture le budget directement sur ton compte publicitaire et peut mettre un peu de temps à valider la publicité.")
          : (en
            ? (editing ? "Your changes will be saved on this campaign. Nothing is launched at this stage." : "The campaign will be saved as a draft. No ad is launched and no performance is simulated at this stage.")
            : (editing ? "Tes modifications seront enregistrées sur cette campagne. Rien n'est lancé à cette étape." : "La campagne sera enregistrée comme brouillon. Aucune publicité n'est lancée et aucune performance n'est simulée à cette étape."))}
      </p>

      {error && <p className="text-sm text-[#991B1B]">{localizeSystemMessage(error, locale)}</p>}

      <div className="sticky bottom-0 -mx-5 mt-4 flex justify-between border-t border-gray-100 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button onClick={onBack} className="text-sm font-medium text-gray-500">
          {en ? "Back" : "Retour"}
        </button>
        <button
          disabled={loading || Boolean(startError)}
          onClick={() => void createDraft()}
          className="rounded-lg bg-[#6366F1] px-5 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {loading ? (en ? "Saving…" : "Enregistrement…") : directLaunch ? (scheduled ? (en ? "Schedule campaign" : "Programmer la campagne") : (en ? "Launch campaign" : "Lancer la campagne")) : (en ? "Continue" : "Continuer")}
        </button>
      </div>
    </div>
  );
}
