"use client";

import { useEffect, useState } from "react";
import { Hourglass, Sparkles, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/i18n";
import { getPaidNotice, getTrialNotice, type TrialNotice } from "@/lib/subscription/trial-notice";

type Props = {
  subscription: { status?: string | null; trial_active?: boolean | null; trial_ends_at?: string | null; current_period_end?: string | null } | null;
  onActivate: () => void;
};

function copyFor(locale: "fr" | "en", notice: TrialNotice) {
  const fr = locale !== "en";
  const left = notice.hoursLeft <= 24
    ? (fr ? `${notice.hoursLeft} h` : `${notice.hoursLeft}h`)
    : (fr ? `${notice.daysLeft} jours` : `${notice.daysLeft} days`);
  if (notice.kind === "paid") {
    return {
      badge: fr ? `Il reste ${left}` : `${left} left`,
      title: fr ? "Ton abonnement arrive à terme" : "Your subscription is ending",
      text: fr
        ? "Renouvelle ton abonnement pour continuer à utiliser Vendeo sans interruption. Tu ne perds aucun jour : le renouvellement s’ajoute à ta fin actuelle."
        : "Renew your subscription to keep using Vendeo without interruption. You lose no days: the renewal is added after your current end date.",
      action: fr ? "Renouveler mon abonnement" : "Renew my subscription",
    };
  }
  if (notice.state === "ended") {
    return {
      badge: fr ? "Essai terminé" : "Trial ended",
      title: fr ? "Ta période d’essai est terminée" : "Your free trial has ended",
      text: fr
        ? "Prends un abonnement pour continuer à utiliser Vendeo et profiter de toutes ses fonctionnalités : IA, Studio, pubs et rapports."
        : "Get a subscription to keep using Vendeo and enjoy all its features: AI, Studio, ads and reports.",
    };
  }
  return {
    badge: fr ? `Il reste ${left}` : `${left} left`,
    title: fr ? "Ta période d’essai arrive à terme" : "Your free trial is ending",
    text: fr
      ? "Prends un abonnement pour continuer à utiliser Vendeo et profiter de toutes ses fonctionnalités : IA, Studio, pubs et rapports."
      : "Get a subscription to keep using Vendeo and enjoy all its features: AI, Studio, ads and reports.",
  };
}

export function TrialEndingPopup({ subscription, onActivate }: Props) {
  const { locale } = useI18n();
  const [open, setOpen] = useState(true);
  const notice = getTrialNotice(subscription) ?? getPaidNotice(subscription);
  const visible = open && notice !== null;

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible]);

  if (!visible || !notice) return null;
  const copy = copyFor(locale === "en" ? "en" : "fr", notice);
  const fr = locale !== "en";

  return (
    <div className="trial-pop-backdrop" role="presentation" onClick={() => setOpen(false)}>
      <section className="trial-pop" role="dialog" aria-modal="true" aria-labelledby="trial-pop-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="trial-pop-close" aria-label={fr ? "Fermer" : "Close"} onClick={() => setOpen(false)}>
          <X size={18} aria-hidden="true" />
        </button>
        <div className="trial-pop-hero" aria-hidden="true">
          <span className="trial-pop-icon"><Hourglass size={30} /></span>
        </div>
        <div className="trial-pop-body">
          <span className="trial-pop-badge">{copy.badge}</span>
          <h2 id="trial-pop-title">{copy.title}</h2>
          <p>{copy.text}</p>
          <button type="button" className="trial-pop-action" onClick={() => { setOpen(false); onActivate(); }}>
            <Sparkles size={17} aria-hidden="true" />
            {"action" in copy && copy.action ? copy.action : fr ? "Activer mon abonnement" : "Activate my subscription"}
          </button>
        </div>
      </section>
    </div>
  );
}
