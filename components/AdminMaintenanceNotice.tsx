"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Info, Loader2, Save, TriangleAlert } from "lucide-react";
import { useI18n } from "@/lib/i18n/i18n";
import { maintenanceTranslations } from "@/lib/i18n/maintenance-copy";
import type { MaintenanceNoticeSettings } from "@/lib/maintenance-notice";
import { fetchAdminJson } from "@/lib/admin-fetch";
import "./admin-maintenance-notice.css";

const DEFAULT_ADMIN_NOTICE: MaintenanceNoticeSettings = {
  enabled: true,
  message_fr: maintenanceTranslations.fr["maintenanceNotice.message"],
  message_en: maintenanceTranslations.en["maintenanceNotice.message"],
};

export function AdminMaintenanceNotice() {
  const { t } = useI18n();
  const [notice, setNotice] = useState<MaintenanceNoticeSettings>(DEFAULT_ADMIN_NOTICE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchAdminJson<{ notice: MaintenanceNoticeSettings }>("/api/admin/maintenance-notice")
      .then((payload) => { if (alive) setNotice(payload.notice); })
      .catch(() => { if (alive) setError(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(false);
    setSaved(false);
    try {
      const response = await fetch("/api/admin/maintenance-notice", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(notice),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.notice) throw new Error("save_failed");
      setNotice(payload.notice);
      setSaved(true);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  const update = (patch: Partial<MaintenanceNoticeSettings>) => {
    setNotice((current) => ({ ...current, ...patch }));
    setSaved(false);
  };

  return (
    <section className="admin-card owner-maintenance-settings" aria-labelledby="admin-maintenance-title">
      <div className="admin-card-head">
        <div>
          <h2 id="admin-maintenance-title">{t("adminMaintenance.title")}</h2>
          <p>{t("adminMaintenance.description")}</p>
        </div>
        <Info size={20} aria-hidden="true" />
      </div>
      {loading ? <p className="owner-maintenance-loading" role="status"><Loader2 size={17} />{t("adminMaintenance.loading")}</p> : (
        <form onSubmit={(event) => void save(event)}>
          <label className="owner-maintenance-toggle">
            <input
              type="checkbox"
              role="switch"
              checked={notice.enabled}
              onChange={(event) => update({ enabled: event.target.checked })}
            />
            <span className="owner-maintenance-switch" aria-hidden="true" />
            <span>{t("adminMaintenance.toggle")}</span>
          </label>
          <label className="owner-maintenance-field">
            <span>{t("adminMaintenance.messageFr")}</span>
            <textarea maxLength={500} rows={4} required value={notice.message_fr} onChange={(event) => update({ message_fr: event.target.value })} />
            <small>{notice.message_fr.length}/500 · {t("adminMaintenance.maxLength")}</small>
          </label>
          <label className="owner-maintenance-field">
            <span>{t("adminMaintenance.messageEn")}</span>
            <textarea maxLength={500} rows={4} required value={notice.message_en} onChange={(event) => update({ message_en: event.target.value })} />
            <small>{notice.message_en.length}/500 · {t("adminMaintenance.maxLength")}</small>
          </label>
          {error && <p className="owner-maintenance-error" role="alert"><TriangleAlert size={16} />{t("adminMaintenance.saveError")}</p>}
          {saved && <p className="owner-maintenance-saved" role="status"><CheckCircle2 size={16} />{t("adminMaintenance.saved")}</p>}
          <button className="admin-refresh owner-maintenance-save" type="submit" disabled={saving || notice.message_fr.trim().length === 0 || notice.message_en.trim().length === 0}>
            {saving ? <Loader2 size={16} className="owner-spinning" /> : <Save size={16} />}
            {saving ? t("adminMaintenance.saving") : t("adminMaintenance.save")}
          </button>
        </form>
      )}
      {error && loading && <p className="owner-maintenance-error" role="alert"><TriangleAlert size={16} />{t("adminMaintenance.loadError")}</p>}
    </section>
  );
}
