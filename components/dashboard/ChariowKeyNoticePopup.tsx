"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n/i18n";

const WHATSAPP_URL = "https://wa.me/22991829482";
const backdropStyle: CSSProperties = {
  position: "fixed", inset: 0, zIndex: 10001, display: "grid", placeItems: "center",
  padding: 12, background: "rgba(14, 23, 39, .58)",
};
const dialogStyle: CSSProperties = {
  position: "relative", width: "min(100%, 540px)", maxHeight: "85vh", overflow: "hidden",
  display: "flex", flexDirection: "column", borderRadius: 18, background: "white", color: "#182230",
  boxShadow: "0 24px 80px rgba(0,0,0,.24)",
};
const scrollStyle: CSSProperties = { overflowY: "auto", padding: "26px clamp(20px, 5vw, 32px) 24px" };
const secondaryStyle: CSSProperties = { border: "1px solid #d8dee8", borderRadius: 10, padding: "11px 15px", minHeight: 44, background: "white", color: "#172b4d", fontWeight: 600, cursor: "pointer" };
const primaryStyle: CSSProperties = { ...secondaryStyle, border: 0, background: "#172b4d", color: "white" };

const noticeCopy: Record<string, { fr: string; en: string }> = {
  title: { fr: "Une petite mise à jour pour connecter ta boutique Chariow", en: "A small update to connect your Chariow store" },
  body: {
    fr: "Nous sommes désolés pour la gêne. Depuis le 28 novembre, Chariow a changé sa façon d'autoriser les applications : pour connecter ta boutique à Vendeo, tu dois maintenant créer une clé API depuis Chariow et la coller dans Vendeo.",
    en: "We’re sorry for the inconvenience. Since November 28, Chariow has changed how it authorizes apps: to connect your store to Vendeo, you now need to create an API key in Chariow and paste it into Vendeo.",
  },
  step1: { fr: "Ouvre Chariow, va dans Paramètres, section Développeur, puis « Clés API ».", en: "Open Chariow, go to Settings, Developer, then “API keys”." },
  step2: { fr: "Clique sur « Créer une clé API », nomme-la « Vendeo » et valide.", en: "Click “Create an API key”, name it “Vendeo” and confirm." },
  step3: { fr: "Copie la clé (elle ne s'affiche qu'une seule fois) et reviens la coller ici.", en: "Copy the key (it is shown only once) and come back to paste it here." },
  help: { fr: "Tes données Vendeo sont conservées. Besoin d'aide ? Écris-nous sur WhatsApp.", en: "Your Vendeo data is safe. Need help? Message us on WhatsApp." },
  connect: { fr: "Connecter ma boutique", en: "Connect my store" },
  later: { fr: "Plus tard", en: "Later" },
  close: { fr: "Fermer", en: "Close" },
};

export type ChariowKeyNoticePopupProps = { onConnect: () => void };

export function ChariowKeyNoticePopup({ onConnect }: ChariowKeyNoticePopupProps) {
  const { locale, t } = useI18n();
  const en = locale === "en";
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);

  function copy(key: string) {
    const translated = t(`chariowNotice.${key}`);
    return translated === `chariowNotice.${key}` ? noticeCopy[key][en ? "en" : "fr"] : translated;
  }

  useEffect(() => {
    let active = true;
    setMounted(true);
    void fetch("/api/onboarding/chariow-key-notice", { method: "POST", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json().catch(() => null) as Promise<{ show?: unknown } | null>;
      })
      .then((result) => { if (active && result?.show === true) setOpen(true); })
      .catch(() => { /* The notice is optional when its claim endpoint is unavailable. */ });
    return () => { active = false; };
  }, []);

  function dismiss() { setOpen(false); }
  function connect() {
    setOpen(false);
    onConnect();
  }

  if (!mounted || !open) return null;
  const help = copy("help");
  const whatsappIndex = help.lastIndexOf("WhatsApp");
  const helpContent = whatsappIndex < 0 ? help : <>
    {help.slice(0, whatsappIndex)}<a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp</a>{help.slice(whatsappIndex + "WhatsApp".length)}
  </>;

  return createPortal(
    <div style={backdropStyle} onMouseDown={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="chariow-key-notice-title" style={dialogStyle} onKeyDown={(event) => { if (event.key === "Escape") dismiss(); }}>
        <button type="button" aria-label={copy("close")} onClick={dismiss} style={{ ...secondaryStyle, position: "absolute", right: 14, top: 14, zIndex: 1, minHeight: 36, padding: "5px 11px", fontSize: 20 }}>×</button>
        <div style={scrollStyle}>
          <h2 id="chariow-key-notice-title" style={{ margin: "0 38px 12px 0", fontSize: "clamp(21px, 5vw, 27px)", lineHeight: 1.25 }}>{copy("title")}</h2>
          <p style={{ lineHeight: 1.6, color: "#526174" }}>{copy("body")}</p>
          <p style={{ margin: "18px 0 8px", fontWeight: 700 }}>{en ? "It takes 1 minute:" : "Ça prend 1 minute :"}</p>
          <ol style={{ paddingLeft: 23, lineHeight: 1.6, display: "grid", gap: 8 }}>
            <li>{copy("step1")}</li>
            <li>{copy("step2")}</li>
            <li>{copy("step3")}</li>
          </ol>
          <p style={{ margin: "18px 0 4px", lineHeight: 1.55 }}>{helpContent}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 22 }}>
            <button type="button" onClick={connect} style={primaryStyle}>{copy("connect")}</button>
            <button type="button" onClick={dismiss} style={secondaryStyle}>{copy("later")}</button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
