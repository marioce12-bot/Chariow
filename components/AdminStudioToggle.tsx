"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { useI18n } from "@/lib/i18n/i18n";
import { fetchAdminJson } from "@/lib/admin-fetch";
import "./admin-maintenance-notice.css";

export function AdminStudioToggle() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [paused, setPaused] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchAdminJson<{ paused: boolean }>("/api/admin/studio-availability")
      .then((payload) => { if (alive) setPaused(payload.paused); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, []);

  async function toggle(nextActive: boolean) {
    if (saving || paused === null) return;
    const nextPaused = !nextActive;
    setSaving(true); setError(false); setSaved(false);
    try {
      const response = await fetch("/api/admin/studio-availability", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paused: nextPaused }) });
      const payload = await response.json().catch(() => null);
      if (!response.ok || typeof payload?.paused !== "boolean") throw new Error("save_failed");
      setPaused(payload.paused); setSaved(true);
    } catch { setError(true); } finally { setSaving(false); }
  }

  return (
    <section className="admin-card owner-maintenance-settings" aria-labelledby="admin-studio-title">
      <div className="admin-card-head">
        <div>
          <h2 id="admin-studio-title">{en ? "Studio availability" : "Disponibilité du Studio"}</h2>
          <p>{en ? "Turn the Studio (image, slideshow, video) on or off for all users. When off, the buttons are greyed out with an “improving” badge and generation is refused." : "Active ou désactive le Studio (image, diaporama, vidéo) pour tous les utilisateurs. Désactivé : les boutons sont grisés avec un badge « en cours d’amélioration » et les générations sont refusées."}</p>
        </div>
        <Sparkles size={20} aria-hidden="true" />
      </div>
      {paused === null && !error ? <p className="owner-maintenance-loading" role="status"><Loader2 size={17} />{en ? "Loading…" : "Chargement…"}</p> : null}
      {paused !== null ? (
        <label className="owner-maintenance-toggle">
          <input type="checkbox" role="switch" checked={!paused} disabled={saving} onChange={(event) => void toggle(event.target.checked)} />
          <span className="owner-maintenance-switch" aria-hidden="true" />
          <span>{paused ? (en ? "Studio is OFF — click to turn it on" : "Studio désactivé — clique pour l’activer") : (en ? "Studio is ON — click to turn it off" : "Studio actif — clique pour le désactiver")}</span>
        </label>
      ) : null}
      {error && <p className="owner-maintenance-error" role="alert"><TriangleAlert size={16} />{en ? "Unable to load or save the setting." : "Impossible de charger ou d’enregistrer le réglage."}</p>}
      {saved && <p className="owner-maintenance-saved" role="status"><CheckCircle2 size={16} />{en ? "Saved. Takes effect within seconds." : "Enregistré. Effet en quelques secondes."}</p>}
    </section>
  );
}
