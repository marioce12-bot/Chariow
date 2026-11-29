"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { MaintenanceNoticeSettings } from "@/lib/maintenance-notice";

const EMPTY_NOTICE: MaintenanceNoticeSettings = {
  enabled: false,
  message_fr: "",
  message_en: "",
};

export const MaintenanceNoticeContext = createContext<MaintenanceNoticeSettings>(EMPTY_NOTICE);

function isNotice(value: unknown): value is MaintenanceNoticeSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const notice = value as Record<string, unknown>;
  return typeof notice.enabled === "boolean"
    && typeof notice.message_fr === "string"
    && typeof notice.message_en === "string";
}

export function MaintenanceNoticeProvider({
  initial,
  children,
}: {
  initial: MaintenanceNoticeSettings;
  children: ReactNode;
}) {
  const [notice, setNotice] = useState(initial);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/maintenance-notice", { cache: "no-store" });
        if (!response.ok) return;
        const payload: unknown = await response.json();
        if (alive && isNotice(payload)) setNotice(payload);
      } catch {
        // Keep the last server-rendered value when the public status endpoint is offline.
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return <MaintenanceNoticeContext.Provider value={notice}>{children}</MaintenanceNoticeContext.Provider>;
}

export function useMaintenanceNotice() {
  return useContext(MaintenanceNoticeContext);
}
