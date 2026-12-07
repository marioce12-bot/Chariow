const OVERLAY_ID = "vendeo-connect-redirect";

/** Libellé affiché sous le spinner pendant l'attente avant la redirection OAuth. */
export function connectRedirectLabel(platformName: string, en: boolean) {
  return en ? `Opening ${platformName}…` : `Ouverture de ${platformName}…`;
}

/** Nom lisible du réseau à partir de l'URL de connexion (…/integrations/meta/connect). */
export function platformNameFromConnectUrl(url: string) {
  if (url.includes("/tiktok/")) return "TikTok Ads";
  if (url.includes("/pinterest/")) return "Pinterest Ads";
  return "Meta Ads";
}

function ensureStyle() {
  if (document.getElementById(`${OVERLAY_ID}-style`)) return;
  const style = document.createElement("style");
  style.id = `${OVERLAY_ID}-style`;
  style.textContent = `@keyframes vendeo-connect-spin{to{transform:rotate(360deg)}}
#${OVERLAY_ID}{position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:rgba(255,255,255,.92);backdrop-filter:blur(4px);color:#3730A3;font:600 15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
#${OVERLAY_ID} .vendeo-connect-spinner{width:44px;height:44px;border-radius:50%;border:4px solid #E0E7FF;border-top-color:#6366F1;animation:vendeo-connect-spin .8s linear infinite}
@media (prefers-reduced-motion:reduce){#${OVERLAY_ID} .vendeo-connect-spinner{animation-duration:2s}}`;
  document.head.appendChild(style);
}

/** Affiche un écran plein cadre (spinner + texte) ; il disparaît si l'utilisateur revient en arrière. */
export function showConnectRedirect(label: string) {
  if (typeof document === "undefined") return;
  ensureStyle();
  document.getElementById(OVERLAY_ID)?.remove();
  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ID;
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-live", "polite");
  const spinner = document.createElement("div");
  spinner.className = "vendeo-connect-spinner";
  const text = document.createElement("span");
  text.textContent = label;
  overlay.append(spinner, text);
  document.body.appendChild(overlay);
  window.addEventListener("pageshow", () => document.getElementById(OVERLAY_ID)?.remove(), { once: true });
}

/** Affiche le spinner puis redirige vers la route de connexion. */
export function beginConnectRedirect(url: string, en: boolean, platformName = platformNameFromConnectUrl(url)) {
  showConnectRedirect(connectRedirectLabel(platformName, en));
  // Laisse le navigateur peindre le spinner avant de quitter la page.
  window.setTimeout(() => { window.location.href = url; }, 30);
}

/** Props à étaler sur un <a href="…/connect"> : spinner, puis redirection. */
export function connectLinkProps(url: string, en: boolean) {
  return {
    href: url,
    onClick: (event: { preventDefault: () => void; metaKey?: boolean; ctrlKey?: boolean; button?: number }) => {
      if (event.metaKey || event.ctrlKey || (event.button ?? 0) !== 0) return;
      event.preventDefault();
      beginConnectRedirect(url, en);
    },
  };
}
