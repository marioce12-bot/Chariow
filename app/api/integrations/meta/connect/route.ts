import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { requireUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";

export async function GET(request: Request) {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const clientId = process.env.META_APP_ID;
  const redirectUri = process.env.META_OAUTH_REDIRECT_URI;
  if (!clientId || !redirectUri) return NextResponse.json({ error: "Meta Ads OAuth n'est pas configuré" }, { status: 500 });
  const state = crypto.randomBytes(32).toString("hex");
  const { error } = await supabase.from("meta_oauth_states").insert({ user_id: user.id, state_hash: encryptSecret(state), expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
  if (error) {
    console.error("Meta OAuth state insert failed", { code: error.code, message: error.message, details: error.details, hint: error.hint });
    return NextResponse.json({ error: "Impossible de préparer la connexion Meta Ads" }, { status: 500 });
  }
  const version = process.env.META_GRAPH_VERSION ?? "v23.0";
  // Sur mobile, l'application Facebook intercepte les liens www.facebook.com / m.facebook.com
  // (App Links) et ouvre le fil d'actualité au lieu de la fenêtre d'autorisation. Le domaine
  // web.facebook.com sert la même boîte de dialogue OAuth sans être capté par l'application.
  // Surchargeable via META_OAUTH_DIALOG_HOST si Meta change de comportement.
  const dialogHost = process.env.META_OAUTH_DIALOG_HOST?.trim() || "web.facebook.com";
  const url = new URL(`https://${dialogHost}/${version}/dialog/oauth`);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  // ads_management is required to create, pause and resume campaigns.
  // pages_show_list / pages_read_engagement support Page selection and reading.
  // Ad creatives use the ad account Marketing API with ads_management, not pages_manage_ads.
  url.searchParams.set("scope", "ads_read,ads_management,ads_mcp_management,business_management,pages_show_list,pages_read_engagement");
  return NextResponse.redirect(url);
}
