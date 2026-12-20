import { NextResponse } from "next/server";
import { isHolidayThemeEnabled } from "@/lib/holiday-theme";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ enabled: await isHolidayThemeEnabled() }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
