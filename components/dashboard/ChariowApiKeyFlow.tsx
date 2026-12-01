"use client";

import { useEffect, useState, type FormEvent, type CSSProperties } from "react";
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

const backdropStyle: CSSProperties = {
  position: "fixed", inset: 0, zIndex: 10000, display: "grid", placeItems: "center",
  padding: 16, background: "rgba(14, 23, 39, .58)",
};
const dialogStyle: CSSProperties = {
  position: "relative", width: "min(100%, 520px)", maxHeight: "85vh", overflowY: "auto",
  borderRadius: 20, background: "#fff", color: "#182230", padding: "28px clamp(20px, 5vw, 36px)",
  boxShadow: "0 24px 80px rgba(0,0,0,.22)",
};
const primaryButtonStyle: CSSProperties = {
  border: 0, borderRadius: 10, padding: "12px 16px", fontWeight: 700, cursor: "pointer",
  background: "#172b4d", color: "white", minHeight: 44,
};
const secondaryButtonStyle: CSSProperties = {
  border: "1px solid #d8dee8", borderRadius: 10, padding: "11px 14px", fontWeight: 600,
  cursor: "pointer", background: "white", color: "#172b4d", minHeight: 44,
};

const flowCopy: Record<string, { fr: string; en: string }> = {
  title: { fr: "Connecte ta boutique Chariow", en: "Connect your Chariow store" },
  intro: { fr: "Crée une clé API Chariow et colle-la ici pour connecter ta boutique à Vendeo.", en: "Create a Chariow API key and paste it here to connect your store to Vendeo." },
  step1: { fr: "Ouvre Chariow et va dans Paramètres, section Développeur, puis Clés API.", en: "Open Chariow and go to Settings, Developer, then API keys." },
  step2: { fr: "Crée une clé API nommée Vendeo avec les autorisations nécessaires.", en: "Create an API key named Vendeo with the required permissions." },
  step3: { fr: "Copie la clé (elle ne s’affiche qu’une seule fois), puis reviens la coller ici.", en: "Copy the key (it is shown only once), then come back and paste it here." },
  openChariow: { fr: "Ouvrir Chariow", en: "Open Chariow" },
  haveKey: { fr: "J’ai déjà ma clé", en: "I already have my key" },
  pastePrompt: { fr: "Colle ta clé API Chariow", en: "Paste your Chariow API key" },
  pasteClipboard: { fr: "Coller depuis le presse-papiers", en: "Paste from clipboard" },
  pasteManual: { fr: "Tu peux aussi coller ta clé directement dans le champ ci-dessous.", en: "You can also paste your key directly into the field below." },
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
  demoPlaceholder: { fr: "Démonstration vidéo bientôt disponible", en: "Video demonstration coming soon" },
  pasteFallback: { fr: "Le collage automatique n’est pas disponible. Colle ta clé dans le champ ci-dessous.", en: "Automatic paste is unavailable. Paste your key into the field below." },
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

  async function pasteFromClipboard() {
    setError("");
    setScopes([]);
    try {
      const clipboard = navigator.clipboard;
      if (!clipboard?.readText) throw new Error("clipboard-unavailable");
      const text = await clipboard.readText();
      if (text) setApiKey(text);
      else setError(copy("pasteFallback"));
    } catch {
      setError(copy("pasteFallback"));
    }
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
      const body: { apiKey: string; storeId?: string } = { apiKey };
      if (storeId) body.storeId = storeId;
      const response = await fetch("/api/integrations/chariow/api-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({})) as ApiErrorPayload;
      if (response.ok) {
        setApiKey("");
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

  const content = <section
    role={embedded ? undefined : "dialog"}
    aria-modal={embedded ? undefined : "true"}
    aria-labelledby="chariow-api-key-title"
    style={embedded ? { ...dialogStyle, width: "100%", maxHeight: "none", boxShadow: "none", border: "1px solid #e5eaf1" } : dialogStyle}
    onKeyDown={(event) => { if (event.key === "Escape" && !embedded) cancelFlow(); }}
  >
    {!embedded && <button type="button" aria-label={copy("close")} onClick={cancelFlow} style={{ ...secondaryButtonStyle, position: "absolute", right: 18, top: 18, minHeight: 36, padding: "5px 11px", fontSize: 20 }}>×</button>}
    <h2 id="chariow-api-key-title" style={{ margin: "0 44px 10px 0", fontSize: "clamp(22px, 5vw, 28px)" }}>{copy("title")}</h2>
    <p style={{ lineHeight: 1.55, color: "#526174" }}>{copy("intro")}</p>

    {step === "instructions" && !success ? <>
      <ol style={{ paddingLeft: 23, lineHeight: 1.65 }}>
        <li>{copy("step1")}</li>
        <li>{copy("step2")}</li>
        <li>{copy("step3")}</li>
      </ol>
      <a href={CHARIOW_HOME_URL} target="_blank" rel="noopener noreferrer" style={{ ...primaryButtonStyle, display: "inline-flex", alignItems: "center", textDecoration: "none", margin: "8px 8px 10px 0" }}>{copy("openChariow")}</a>
      <div aria-label={copy("demoPlaceholder")} style={{ margin: "8px 0 16px", minHeight: 64, display: "grid", placeItems: "center", border: "1px dashed #c8d1de", borderRadius: 12, color: "#69788b", textAlign: "center", padding: 12 }}>{copy("demoPlaceholder")}</div>
      <button type="button" style={primaryButtonStyle} onClick={() => { setError(""); setStep("paste"); }}>{copy("haveKey")}</button>
    </> : null}

    {step === "paste" && !success ? <form onSubmit={(event) => void submitKey(event)}>
      <p style={{ margin: "14px 0 10px" }}>{copy("pastePrompt")}</p>
      <button type="button" style={secondaryButtonStyle} onClick={() => void pasteFromClipboard()} disabled={busy}>{copy("pasteClipboard")}</button>
      <p style={{ color: "#667487", fontSize: 14, margin: "10px 0 8px" }}>{copy("pasteManual")}</p>
      <label style={{ display: "grid", gap: 7, fontWeight: 600 }}>
        <span>{copy("inputLabel")}</span>
        <input
          type="password"
          value={apiKey}
          onChange={(event) => { setApiKey(event.target.value); setError(""); setErrorCode(""); setGenericError(false); setScopes([]); }}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          aria-label={copy("inputLabel")}
          style={{ width: "100%", boxSizing: "border-box", border: "1px solid #ccd5e1", borderRadius: 9, minHeight: 46, padding: "10px 12px", font: "inherit" }}
        />
      </label>
      {error ? <p role="alert" style={{ color: "#ad2727", lineHeight: 1.45 }}>{error}{genericError ? <><br /><small style={{ fontSize: 12 }}>Code : {errorCode || "UNKNOWN"} · <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">{copy("help")}</a></small></> : null}</p> : null}
      {scopes.length > 0 ? <ul aria-label={copy("scopes")} style={{ marginTop: -4, paddingLeft: 23, lineHeight: 1.5 }}>{scopes.map((scope, index) => <li key={`${scope}-${index}`}>{scope}</li>)}</ul> : null}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 18 }}>
        <button type="submit" style={primaryButtonStyle} disabled={busy || !apiKey.trim()}>{busy ? (en ? "Connecting…" : "Connexion…") : copy("submit")}</button>
        <button type="button" style={secondaryButtonStyle} onClick={() => { setError(""); setScopes([]); setStep("instructions"); }}>{copy("back")}</button>
        {onCancel ? <button type="button" style={secondaryButtonStyle} onClick={cancelFlow} disabled={busy}>{copy("cancel")}</button> : null}
      </div>
    </form> : null}

    {success ? <p role="status">{copy("success")}</p> : null}
    <p style={{ marginTop: 22, fontSize: 14 }}><a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">{copy("help")}</a></p>
  </section>;

  if (embedded) return content;
  return <div style={backdropStyle} onMouseDown={(event) => { if (event.target === event.currentTarget) cancelFlow(); }}>
    {content}
  </div>;
}
