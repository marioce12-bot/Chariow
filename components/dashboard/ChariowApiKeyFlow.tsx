"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n/i18n";

export const CHARIOW_API_KEY_STEP_STORAGE_KEY = "vendeo_chariow_api_key_flow_step_v1";
const CHARIOW_HOME_URL = "https://app.chariow.com";
const WHATSAPP_URL = "https://wa.me/22991829482";

type FlowStep = "instructions" | "paste";
type ApiErrorPayload = { code?: string; missing_scopes?: unknown; retry_after_seconds?: unknown };
type ChariowApiKeyFlowProps = {
  storeId?: string | null;
  onConnected: () => void;
  onCancel?: () => void;
  embedded?: boolean;
};

const flowStyles = `
.cak-backdrop{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:16px;background:rgba(15,23,42,.62);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);animation:cak-fade .18s ease-out}
.cak-dialog{position:relative;box-sizing:border-box;width:min(100%,480px);max-height:92vh;max-height:92dvh;overflow-y:auto;border-radius:26px;background:#fff;color:#0f172a;padding:28px 22px 20px;box-shadow:0 32px 80px -24px rgba(15,23,42,.55),0 0 0 1px rgba(15,23,42,.06);animation:cak-pop .24s cubic-bezier(.2,.8,.2,1);font-family:inherit;-webkit-overflow-scrolling:touch}
.cak-dialog.cak-embedded{width:100%;max-height:none;overflow:visible;box-shadow:none;border:1px solid #e2e8f0;animation:none}
.cak-dialog *{box-sizing:border-box}
.cak-top{display:flex;align-items:center;gap:14px;margin-bottom:14px;padding-right:44px}
.cak-icon{flex:none;width:52px;height:52px;border-radius:16px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,#1e3a8a 0%,#4f46e5 55%,#7c3aed 100%);box-shadow:0 10px 22px -10px rgba(79,70,229,.8)}
.cak-title{margin:0;font-size:21px;line-height:1.2;font-weight:800;letter-spacing:-.02em;color:#0f172a}
.cak-intro{margin:0 0 18px;font-size:14.5px;line-height:1.6;color:#475569}
.cak-close{position:absolute;top:16px;right:16px;width:38px;height:38px;display:grid;place-items:center;border:0;border-radius:999px;background:#f1f5f9;color:#475569;cursor:pointer;transition:background .15s,color .15s}
.cak-close:hover{background:#e2e8f0;color:#0f172a}
.cak-steps{list-style:none;margin:0 0 18px;padding:0;display:grid;gap:10px;counter-reset:cak}
.cak-step{display:flex;align-items:flex-start;gap:12px;padding:13px 14px;border-radius:16px;background:#f8fafc;border:1px solid #e8edf4;font-size:14.5px;line-height:1.55;color:#1e293b}
.cak-num{flex:none;width:28px;height:28px;border-radius:999px;display:grid;place-items:center;font-size:13px;font-weight:800;color:#4338ca;background:#e0e7ff}
.cak-step-text{padding-top:3px}
.cak-actions{display:grid;gap:10px}
.cak-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cak-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:50px;padding:0 18px;border-radius:14px;border:1px solid transparent;font:inherit;font-size:15px;font-weight:700;text-decoration:none;cursor:pointer;transition:transform .12s,box-shadow .15s,background .15s,border-color .15s,opacity .15s;-webkit-tap-highlight-color:transparent}
.cak-btn:active{transform:scale(.985)}
.cak-btn:focus-visible,.cak-close:focus-visible{outline:3px solid rgba(99,102,241,.45);outline-offset:2px}
.cak-btn:disabled{opacity:.5;cursor:not-allowed;transform:none}
.cak-primary{color:#fff;background:linear-gradient(135deg,#1e3a8a 0%,#4338ca 100%);box-shadow:0 12px 24px -12px rgba(67,56,202,.75)}
.cak-primary:hover:not(:disabled){box-shadow:0 14px 28px -10px rgba(67,56,202,.85);filter:brightness(1.06)}
.cak-secondary{color:#1e293b;background:#fff;border-color:#d5dce8}
.cak-secondary:hover:not(:disabled){background:#f8fafc;border-color:#b6c1d3}
.cak-prompt{margin:0 0 12px;font-size:14.5px;line-height:1.5;color:#475569}
.cak-label{display:block;margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.02em;text-transform:uppercase;color:#334155}
.cak-input{display:block;width:100%;min-height:52px;padding:0 14px;border-radius:14px;border:1.5px solid #cfd8e5;background:#f8fafc;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:15px;transition:border-color .15s,box-shadow .15s,background .15s}
.cak-input:focus{outline:none;border-color:#6366f1;background:#fff;box-shadow:0 0 0 4px rgba(99,102,241,.18)}
.cak-hint{display:flex;align-items:flex-start;gap:8px;margin:10px 0 0;font-size:13px;line-height:1.5;color:#64748b}
.cak-hint svg{flex:none;margin-top:2px;color:#16a34a}
.cak-error{display:flex;gap:10px;align-items:flex-start;margin:14px 0 0;padding:12px 14px;border-radius:14px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;font-size:14px;line-height:1.5}
.cak-error svg{flex:none;margin-top:2px}
.cak-error small{display:block;margin-top:4px;font-size:12px;color:#991b1b}
.cak-error a{color:inherit;font-weight:700}
.cak-scopes{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0;padding:0;list-style:none}
.cak-scopes li{padding:4px 10px;border-radius:999px;background:#fee2e2;color:#991b1b;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;font-weight:600}
.cak-success{display:flex;align-items:center;gap:10px;margin:0;padding:14px;border-radius:14px;background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;font-weight:600}
.cak-footer{margin:20px 0 0;padding-top:16px;border-top:1px solid #eef2f7;text-align:center;font-size:14px}
.cak-footer a{color:#4338ca;font-weight:700;text-decoration:none}
.cak-footer a:hover{text-decoration:underline}
@keyframes cak-fade{from{opacity:0}to{opacity:1}}
@keyframes cak-pop{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}
@media (max-width:420px){.cak-dialog{padding:24px 18px 18px;border-radius:22px}.cak-title{font-size:19px}.cak-icon{width:46px;height:46px;border-radius:14px}}
@media (prefers-reduced-motion:reduce){.cak-backdrop,.cak-dialog{animation:none}.cak-btn{transition:none}}
`;

const KeyIcon = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="7.5" cy="15.5" r="4.5" />
    <path d="m10.7 12.3 9.8-9.8M16 7l3 3M14 9l2 2" />
  </svg>
);
const ExternalIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15 3h6v6M10 14 21 3M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
  </svg>
);
const LockIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);
const AlertIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16.5v.01" />
  </svg>
);
const CheckIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12.5 2.8 2.8L16 9.5" />
  </svg>
);

const flowCopy: Record<string, { fr: string; en: string }> = {
  title: { fr: "Connecte ta boutique Chariow", en: "Connect your Chariow store" },
  intro: { fr: "Crée une clé API Chariow et colle-la ici pour connecter ta boutique à Vendeo.", en: "Create a Chariow API key and paste it here to connect your store to Vendeo." },
  step1: { fr: "Ouvre Chariow et va dans Paramètres, section Développeur, puis Clés API.", en: "Open Chariow and go to Settings, Developer, then API keys." },
  step2: { fr: "Crée une clé API nommée Vendeo avec les autorisations nécessaires.", en: "Create an API key named Vendeo with the required permissions." },
  step3: { fr: "Copie la clé (elle ne s’affiche qu’une seule fois), puis reviens la coller ici.", en: "Copy the key (it is shown only once), then come back and paste it here." },
  openChariow: { fr: "Ouvrir Chariow", en: "Open Chariow" },
  haveKey: { fr: "J’ai déjà ma clé", en: "I already have my key" },
  pastePrompt: { fr: "Colle ta clé API Chariow", en: "Paste your Chariow API key" },
  pasteManual: { fr: "Ta clé reste chiffrée et n’est jamais stockée dans ton navigateur.", en: "Your key stays encrypted and is never stored in your browser." },
  pulseTitle: { fr: "Ventes en temps réel (recommandé)", en: "Real-time sales (recommended)" },
  pulseGuide: { fr: "Dans Chariow : Automatisations > Pulses > créer un Pulse, événement « Vente réussie », avec l’URL ci-dessous. Colle ensuite le secret du Pulse (whsec_…) ici.", en: "In Chariow: Automations > Pulses > create a Pulse for the “Successful sale” event with the URL below. Then paste the Pulse secret (whsec_…) here." },
  pulseLabel: { fr: "Secret du Pulse (optionnel)", en: "Pulse secret (optional)" },
  pulseInvalid: { fr: "Le secret du Pulse doit commencer par whsec_. Copie-le depuis Chariow (Automatisations > Pulses).", en: "The Pulse secret must start with whsec_. Copy it from Chariow (Automations > Pulses)." },
  submit: { fr: "Connecter ma boutique", en: "Connect my store" },
  cancel: { fr: "Annuler", en: "Cancel" },
  back: { fr: "Retour", en: "Back" },
  success: { fr: "Ta boutique Chariow est connectée.", en: "Your Chariow store is connected." },
  invalid: { fr: "Cette clé semble invalide. Vérifie-la ou crée une nouvelle clé dans Chariow.", en: "This key looks invalid. Check it or create a new key in Chariow." },
  scopes: { fr: "La clé doit inclure les autorisations suivantes :", en: "The key must include the following permissions:" },
  rateLimit: { fr: "Trop de tentatives. Réessaie dans quelques instants.", en: "Too many attempts. Please try again shortly." },
  limit: { fr: "La limite de boutiques de ton abonnement est atteinte.", en: "Your plan's store limit has been reached." },
  unavailable: { fr: "Chariow est momentanément indisponible. Réessaie plus tard.", en: "Chariow is temporarily unavailable. Please try again later." },
  alreadyConnected: { fr: "Cette boutique Chariow est déjà reliée à un autre compte Vendeo.", en: "This Chariow store is already connected to another Vendeo account." },
  help: { fr: "Besoin d’aide ? Écris-nous sur WhatsApp.", en: "Need help? Message us on WhatsApp." },
  inputLabel: { fr: "Clé API Chariow", en: "Chariow API key" },
  close: { fr: "Fermer", en: "Close" },
  generic: { fr: "Une erreur est survenue. Vérifie ta clé et réessaie.", en: "Something went wrong. Check your key and try again." },
  charIowApiError: { fr: "Chariow a refusé une requête. Vérifie les accès de la clé ou réessaie plus tard.", en: "Chariow rejected a request. Check the key's permissions or try again later." },
  invalidStore: { fr: "Chariow n’a pas renvoyé l’identifiant de boutique attendu. Contacte-nous pour vérifier la connexion.", en: "Chariow did not return a usable store identifier. Contact us to check the connection." },
  storeMismatch: { fr: "Cette clé appartient à une autre boutique Chariow. Choisis la bonne boutique Vendeo ou utilise une nouvelle connexion.", en: "This key belongs to another Chariow store. Choose the matching Vendeo store or start a new connection." },
  storeNotFound: { fr: "La boutique Vendeo sélectionnée est introuvable. Actualise la page puis réessaie.", en: "The selected Vendeo store could not be found. Refresh the page and try again." },
  lookupFailed: { fr: "Impossible de vérifier l’enregistrement de la boutique. Réessaie plus tard.", en: "We couldn't check the store record. Please try again later." },
  limitCheckFailed: { fr: "Impossible de vérifier la limite de boutiques. Réessaie plus tard.", en: "We couldn't check your store limit. Please try again later." },
  encryptionUnavailable: { fr: "La connexion sécurisée est indisponible. Réessaie plus tard.", en: "Secure connection storage is temporarily unavailable. Please try again later." },
  saveFailed: { fr: "La clé est valide, mais Vendeo n’a pas pu enregistrer la connexion. Réessaie plus tard.", en: "The key is valid, but Vendeo couldn't save the connection. Please try again later." },
};

function readSavedStep(): FlowStep {
  try {
    return window.sessionStorage.getItem(CHARIOW_API_KEY_STEP_STORAGE_KEY) === "paste" ? "paste" : "instructions";
  } catch {
    return "instructions";
  }
}

export function ChariowApiKeyFlow({ storeId, onConnected, onCancel, embedded = false }: ChariowApiKeyFlowProps) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const [step, setStep] = useState<FlowStep>("instructions");
  const [stepRestored, setStepRestored] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [pulseSecret, setPulseSecret] = useState("");
  const pulseUrl = typeof window === "undefined" ? "/api/integrations/chariow/pulses" : `${window.location.origin}/api/integrations/chariow/pulses`;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [genericError, setGenericError] = useState(false);
  const [scopes, setScopes] = useState<string[]>([]);
  const [modalOpen, setModalOpen] = useState(true);
  const [success, setSuccess] = useState(false);

  function copy(key: string) {
    const translated = t(`chariowApiKey.${key}`);
    return translated === `chariowApiKey.${key}` ? flowCopy[key][en ? "en" : "fr"] : translated;
  }

  useEffect(() => {
    setStep(readSavedStep());
    setStepRestored(true);
  }, []);

  useEffect(() => {
    if (!stepRestored) return;
    try {
      if (step === "paste") window.sessionStorage.setItem(CHARIOW_API_KEY_STEP_STORAGE_KEY, "paste");
      else window.sessionStorage.removeItem(CHARIOW_API_KEY_STEP_STORAGE_KEY);
    } catch {
      // The flow remains usable when session storage is unavailable.
    }
  }, [step, stepRestored]);

  function clearSavedStep() {
    try { window.sessionStorage.removeItem(CHARIOW_API_KEY_STEP_STORAGE_KEY); } catch { /* best effort */ }
  }

  function cancelFlow() {
    clearSavedStep();
    setApiKey("");
    if (!embedded) setModalOpen(false);
    onCancel?.();
  }

  async function submitKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !apiKey.trim()) return;
    const keyInput = event.currentTarget.querySelector<HTMLInputElement>('input[type="password"]');
    setBusy(true);
    setError("");
    setErrorCode("");
    setGenericError(false);
    setScopes([]);
    try {
      const body: { apiKey: string; storeId?: string; pulseSecret?: string } = { apiKey };
      if (storeId) body.storeId = storeId;
      if (pulseSecret.trim()) body.pulseSecret = pulseSecret.trim();
      const response = await fetch("/api/integrations/chariow/api-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({})) as ApiErrorPayload;
      if (response.ok) {
        setApiKey("");
        setPulseSecret("");
        if (keyInput) keyInput.value = "";
        clearSavedStep();
        setSuccess(true);
        setBusy(false);
        if (!embedded) setModalOpen(false);
        onConnected();
        return;
      }

      setErrorCode(typeof payload?.code === "string" ? payload.code : "UNKNOWN");
      switch (payload?.code) {
        case "INVALID_KEY_FORMAT":
        case "INVALID_API_KEY":
          setError(copy("invalid"));
          break;
        case "MISSING_SCOPES": {
          setError(copy("scopes"));
          const missing = Array.isArray(payload.missing_scopes)
            ? payload.missing_scopes.filter((scope): scope is string => typeof scope === "string")
            : [];
          setScopes(missing);
          break;
        }
        case "RATE_LIMITED": {
          const seconds = typeof payload.retry_after_seconds === "number" && Number.isFinite(payload.retry_after_seconds)
            ? Math.max(0, Math.ceil(payload.retry_after_seconds)) : null;
          const base = copy("rateLimit");
          setError(seconds === null ? base : `${base} (${seconds} ${en ? "seconds" : "secondes"}).`);
          break;
        }
        case "INVALID_PULSE_SECRET":
          setError(copy("pulseInvalid"));
          break;
        case "STORE_LIMIT":
          setError(copy("limit"));
          break;
        case "STORE_ALREADY_CONNECTED":
          setError(copy("alreadyConnected"));
          break;
        case "CHARIOW_UNAVAILABLE":
          setError(copy("unavailable"));
          break;
        case "CHARIOW_API_ERROR":
          setError(copy("charIowApiError"));
          break;
        case "INVALID_STORE_RESPONSE":
          setError(copy("invalidStore"));
          break;
        case "STORE_MISMATCH":
          setError(copy("storeMismatch"));
          break;
        case "STORE_NOT_FOUND":
          setError(copy("storeNotFound"));
          break;
        case "STORE_LOOKUP_FAILED":
          setError(copy("lookupFailed"));
          break;
        case "STORE_LIMIT_CHECK_FAILED":
          setError(copy("limitCheckFailed"));
          break;
        case "ENCRYPTION_UNAVAILABLE":
          setError(copy("encryptionUnavailable"));
          break;
        case "STORE_SAVE_FAILED":
          setError(copy("saveFailed"));
          break;
        default:
          setError(copy("generic"));
          setGenericError(true);
      }
    } catch {
      setError(copy("unavailable"));
    } finally {
      setBusy(false);
    }
  }

  if (!embedded && !modalOpen) return null;

  const steps = [copy("step1"), copy("step2"), copy("step3")];

  const content = <section
    role={embedded ? undefined : "dialog"}
    aria-modal={embedded ? undefined : "true"}
    aria-labelledby="chariow-api-key-title"
    className={embedded ? "cak-dialog cak-embedded" : "cak-dialog"}
    onKeyDown={(event) => { if (event.key === "Escape" && !embedded) cancelFlow(); }}
  >
    <style>{flowStyles}</style>
    {!embedded && <button type="button" className="cak-close" aria-label={copy("close")} onClick={cancelFlow}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
    </button>}

    <div className="cak-top">
      <span className="cak-icon"><KeyIcon /></span>
      <h2 id="chariow-api-key-title" className="cak-title">{copy("title")}</h2>
    </div>
    <p className="cak-intro">{copy("intro")}</p>

    {step === "instructions" && !success ? <>
      <ol className="cak-steps">
        {steps.map((text, index) => <li key={index} className="cak-step">
          <span className="cak-num" aria-hidden="true">{index + 1}</span>
          <span className="cak-step-text">{text}</span>
        </li>)}
      </ol>
      <div className="cak-actions">
        <a href={CHARIOW_HOME_URL} target="_blank" rel="noopener noreferrer" className="cak-btn cak-primary">{copy("openChariow")}<ExternalIcon /></a>
        <button type="button" className="cak-btn cak-secondary" onClick={() => { setError(""); setStep("paste"); }}>{copy("haveKey")}</button>
      </div>
    </> : null}

    {step === "paste" && !success ? <form onSubmit={(event) => void submitKey(event)}>
      <p className="cak-prompt">{copy("pastePrompt")}</p>
      <label>
        <span className="cak-label">{copy("inputLabel")}</span>
        <input
          className="cak-input"
          type="password"
          value={apiKey}
          onChange={(event) => { setApiKey(event.target.value); setError(""); setErrorCode(""); setGenericError(false); setScopes([]); }}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          aria-label={copy("inputLabel")}
        />
      </label>
      <p className="cak-hint"><LockIcon /><span>{copy("pasteManual")}</span></p>
      <p className="cak-prompt" style={{ marginTop: 16 }}><strong>{copy("pulseTitle")}</strong><br />{copy("pulseGuide")}</p>
      <label>
        <span className="cak-label">URL</span>
        <input className="cak-input" type="text" readOnly value={pulseUrl} onFocus={(event) => event.currentTarget.select()} aria-label="URL du Pulse" />
      </label>
      <label>
        <span className="cak-label">{copy("pulseLabel")}</span>
        <input
          className="cak-input"
          type="password"
          value={pulseSecret}
          onChange={(event) => { setPulseSecret(event.target.value); setError(""); setErrorCode(""); }}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          placeholder="whsec_…"
          aria-label={copy("pulseLabel")}
        />
      </label>
      {error ? <div role="alert" className="cak-error">
        <AlertIcon />
        <div>
          {error}
          {genericError ? <small>Code : {errorCode || "UNKNOWN"} · <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">{copy("help")}</a></small> : null}
          {scopes.length > 0 ? <ul aria-label={copy("scopes")} className="cak-scopes">{scopes.map((scope, index) => <li key={`${scope}-${index}`}>{scope}</li>)}</ul> : null}
        </div>
      </div> : null}
      <div className="cak-actions" style={{ marginTop: 18 }}>
        <button type="submit" className="cak-btn cak-primary" disabled={busy || !apiKey.trim()}>{busy ? (en ? "Connecting…" : "Connexion…") : copy("submit")}</button>
        <div className="cak-row" style={onCancel ? undefined : { gridTemplateColumns: "1fr" }}>
          <button type="button" className="cak-btn cak-secondary" onClick={() => { setError(""); setScopes([]); setStep("instructions"); }}>{copy("back")}</button>
          {onCancel ? <button type="button" className="cak-btn cak-secondary" onClick={cancelFlow} disabled={busy}>{copy("cancel")}</button> : null}
        </div>
      </div>
    </form> : null}

    {success ? <p role="status" className="cak-success"><CheckIcon />{copy("success")}</p> : null}
    <p className="cak-footer"><a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">{copy("help")}</a></p>
  </section>;

  if (embedded) return content;
  return <div className="cak-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) cancelFlow(); }}>
    {content}
  </div>;
}
