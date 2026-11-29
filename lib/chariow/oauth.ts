const CHARIOW_CALLBACK_PATH = "/api/integrations/chariow/callback";

export type ChariowRedirectUriValidation =
  | { redirectUri: string }
  | { error: string };

export function validateChariowRedirectUri(configured: string | undefined): ChariowRedirectUriValidation {
  if (typeof configured !== "string" || configured.trim() === "") {
    return { error: "CHARIOW_OAUTH_REDIRECT_URI is missing" };
  }

  const redirectUri = configured.trim();
  if (/\s/.test(redirectUri)) {
    return { error: "CHARIOW_OAUTH_REDIRECT_URI must not contain whitespace" };
  }

  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    return { error: "CHARIOW_OAUTH_REDIRECT_URI must be a valid absolute URL" };
  }

  if (parsed.protocol !== "https:") {
    return { error: "CHARIOW_OAUTH_REDIRECT_URI must use HTTPS" };
  }
  if (parsed.pathname !== CHARIOW_CALLBACK_PATH) {
    return { error: `CHARIOW_OAUTH_REDIRECT_URI must point to ${CHARIOW_CALLBACK_PATH}` };
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { error: "CHARIOW_OAUTH_REDIRECT_URI must not contain credentials, a query, or a fragment" };
  }

  return { redirectUri };
}
