import { unstable_cache } from "next/cache";
import { maintenanceTranslations } from "@/lib/i18n/maintenance-copy";
import { createAdminClient } from "@/lib/supabase/admin";

export const MAINTENANCE_NOTICE_KEY = "maintenance_notice";
export const MAINTENANCE_NOTICE_CACHE_TAG = "maintenance-notice";
export const MAINTENANCE_NOTICE_MAX_LENGTH = 500;

export type MaintenanceNoticeSettings = {
  enabled: boolean;
  message_fr: string;
  message_en: string;
};

export const DEFAULT_MAINTENANCE_NOTICE: MaintenanceNoticeSettings = {
  enabled: true,
  message_fr: maintenanceTranslations.fr["maintenanceNotice.message"],
  message_en: maintenanceTranslations.en["maintenanceNotice.message"],
};

export function normalizeMaintenanceNotice(value: unknown): MaintenanceNoticeSettings {
  const setting = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const messageFr = typeof setting.message_fr === "string" && setting.message_fr.trim()
    ? setting.message_fr.slice(0, MAINTENANCE_NOTICE_MAX_LENGTH)
    : DEFAULT_MAINTENANCE_NOTICE.message_fr;
  const messageEn = typeof setting.message_en === "string" && setting.message_en.trim()
    ? setting.message_en.slice(0, MAINTENANCE_NOTICE_MAX_LENGTH)
    : DEFAULT_MAINTENANCE_NOTICE.message_en;
  return {
    enabled: typeof setting.enabled === "boolean" ? setting.enabled : DEFAULT_MAINTENANCE_NOTICE.enabled,
    message_fr: messageFr,
    message_en: messageEn,
  };
}

const readCachedMaintenanceNotice = unstable_cache(
  async (): Promise<MaintenanceNoticeSettings> => {
    try {
      const { data, error } = await createAdminClient()
        .from("platform_settings")
        .select("value")
        .eq("key", MAINTENANCE_NOTICE_KEY)
        .maybeSingle();
      if (error) {
        console.error("Maintenance notice setting read failed", { code: error.code ?? "unknown" });
        return DEFAULT_MAINTENANCE_NOTICE;
      }
      return normalizeMaintenanceNotice(data?.value);
    } catch {
      // Vendeo stays available even if the settings store is temporarily unavailable.
      console.error("Maintenance notice setting read failed", { code: "read_failed" });
      return DEFAULT_MAINTENANCE_NOTICE;
    }
  },
  ["maintenance-notice-setting-v1"],
  { revalidate: 60, tags: [MAINTENANCE_NOTICE_CACHE_TAG] },
);

export async function getMaintenanceNotice(): Promise<MaintenanceNoticeSettings> {
  return readCachedMaintenanceNotice();
}
