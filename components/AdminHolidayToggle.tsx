"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Snowflake, TriangleAlert } from "lucide-react";
import { useI18n } from "@/lib/i18n/i18n";
import { fetchAdminJson } from "@/lib/admin-fetch";
import "./admin-maintenance-notice.css";

export function AdminHolidayToggle() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchAdminJson<{ enabled: boolean }>("/api/admin/holiday-theme")
      .then((payload) => { if (alive) setEnabled(payload.enabled); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, []);

  async function toggle(nextEnabled: boolean) {
    if (saving || enabled === null) return;
    setSaving(true); setError(false); setSaved(false);
    try {
      const response = await fetch("/api/admin/holiday-theme", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: nextEnabled }) });
      const payload = await response.json().catch(() => null);
      if (!response.ok || typeof payload?.enabled !== "boolean") throw new Error("save_failed");
      setEnabled(payload.enabled); setSaved(true);
    } catch { setError(true); } finally { setSaving(false); }
  }

  return (
    <section className="admin-card owner-maintenance-settings" aria-labelledby="admin-holiday-title">
      <div className="admin-card-head">
        <div>
          <h2 id="admin-holiday-title">{en ? "Christmas theme" : "Thème de Noël"}</h2>
          <p>{en ? "Turns the red and white holiday look on or off for everyone: garland, Santa hat on the logo and light falling snowflakes." : "Active ou désactive pour tous l’habillage rouge et blanc : guirlande, bonnet de Père Noël sur le logo et légers flocons qui tombent."}</p>
        </div>
        <Snowflake size={20} aria-hidden="true" />
      </div>
      {enabled === null && !error ? <p className="owner-maintenance-loading" role="status"><Loader2 size={17} />{en ? "Loading…" : "Chargement…"}</p> : null}
      {enabled !== null ? (
        <label className="owner-maintenance-toggle">
          <input type="checkbox" role="switch" checked={enabled} disabled={saving} onChange={(event) => void toggle(event.target.checked)} />
          <span className="owner-maintenance-switch" aria-hidden="true" />
          <span>{enabled ? (en ? "Christmas theme is ON — click to turn it off" : "Thème de Noël actif — clique pour le désactiver") : (en ? "Christmas theme is OFF — click to turn it on" : "Thème de Noël désactivé — clique pour l’activer")}</span>
        </label>
      ) : null}
      {error && <p className="owner-maintenance-error" role="alert"><TriangleAlert size={16} />{en ? "Unable to load or save the setting." : "Impossible de charger ou d’enregistrer le réglage."}</p>}
      {saved && <p className="owner-maintenance-saved" role="status"><CheckCircle2 size={16} />{en ? "Saved. Takes effect within seconds." : "Enregistré. Effet en quelques secondes."}</p>}
    </section>
  );
}
