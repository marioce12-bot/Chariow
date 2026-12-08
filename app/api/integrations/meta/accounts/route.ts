import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { isMetaReconnectRequired } from "@/lib/meta/connection-state";

export async function GET() {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const { data, error } = await supabase.from("meta_ad_accounts").select("id,meta_account_id,name,currency,last_synced_at,is_active,account_status,is_selected,last_backfill_at,backfill_status,backfill_next_from,last_sync_error").eq("user_id", user.id).eq("is_active", true).order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const accounts = (data ?? []).map((account) => ({
    ...account,
    needs_reconnect: isMetaReconnectRequired(account.last_sync_error),
  }));
  return NextResponse.json({ accounts });
}
