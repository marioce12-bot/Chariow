import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { isStudioPaused } from "@/lib/studio/availability-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const { user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  return NextResponse.json({ paused: await isStudioPaused() }, { headers: { "Cache-Control": "no-store" } });
}
