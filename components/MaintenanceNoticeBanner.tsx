"use client";

import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/i18n";
import { useMaintenanceNotice } from "@/components/MaintenanceNoticeContext";
import "@/app/maintenance-notice.css";

export const MAINTENANCE_NOTICE_DISMISSED_KEY = "vendeo_maintenance_notice_dismissed";

export function MaintenanceNoticeBanner() {
  const { locale, t } = useI18n();
  const notice = useMaintenanceNotice();
  const [dismissed, setDismissed] = useState(false);
  const message = locale === "en"
    ? notice.message_en || t("maintenanceNotice.message")
    : notice.message_fr || t("maintenanceNotice.message");

  useEffect(() => {
    if (!notice.enabled) {
      try { window.sessionStorage.removeItem(MAINTENANCE_NOTICE_DISMISSED_KEY); } catch { /* Optional browser storage. */ }
      setDismissed(false);
      return;
    }
    try { setDismissed(window.sessionStorage.getItem(MAINTENANCE_NOTICE_DISMISSED_KEY) === "1"); }
    catch { setDismissed(false); }
  }, [notice.enabled]);

  if (!notice.enabled || dismissed) return null;
  return (
    <aside className="maintenance-notice-banner" role="status" aria-live="polite">
      <div className="maintenance-notice-content">
        <Info size={18} aria-hidden="true" />
        <p>{message}</p>
        <button
          type="button"
          aria-label={t("maintenanceNotice.close")}
          onClick={() => {
            try { window.sessionStorage.setItem(MAINTENANCE_NOTICE_DISMISSED_KEY, "1"); } catch { /* The banner can still be closed for this render. */ }
            setDismissed(true);
          }}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
