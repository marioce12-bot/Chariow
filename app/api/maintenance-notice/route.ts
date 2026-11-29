import { NextResponse } from "next/server";
import { getMaintenanceNotice } from "@/lib/maintenance-notice";

export const dynamic = "force-dynamic";

export async function GET() {
  const notice = await getMaintenanceNotice();
  return NextResponse.json(
    {
      enabled: notice.enabled,
      message_fr: notice.message_fr,
      message_en: notice.message_en,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
