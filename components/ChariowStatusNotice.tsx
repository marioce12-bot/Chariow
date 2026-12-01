"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/i18n";
import { ChariowApiKeyFlow } from "@/components/dashboard/ChariowApiKeyFlow";

const STATUS_COOKIE = "vendeo_chariow_status";

type Status = "unavailable" | "refused" | "expired";
type NoticeMessage = { title: string; text: string; action: string };

const MESSAGES_FR: Record<Status, NoticeMessage> = {
  unavailable: {
    title: "Chariow est injoignable",
    text: "Chariow ne répond pas pour le moment. Réessaie dans quelques minutes. L’état précédent de ta boutique a été conservé.",
    action: "Réessayer",
  },
  refused: {
    title: "La connexion Chariow est momentanément refusée, nous sommes prévenus",
    text: "Réessaie dans quelques minutes. L’état précédent de ta boutique a été conservé.",
    action: "Réessayer",
  },
  expired: {
    title: "La connexion à Chariow a expiré",
    text: "Reconnecte ta boutique avec une nouvelle clé API pour retrouver tes produits et tes chiffres.",
    action: "Reconnecter",
  },
};

const MESSAGES_EN: Record<Status, NoticeMessage> = {
  unavailable: {
    title: "Chariow cannot be reached",
    text: "Chariow is not responding right now. Try again in a few minutes. Your store's previous state has been preserved.",
    action: "Try again",
  },
  refused: {
    title: "The Chariow connection was temporarily refused; we have been notified",
    text: "Try again in a few minutes. Your store's previous state has been preserved.",
    action: "Try again",
  },
  expired: {
    title: "Your Chariow connection has expired",
    text: "Reconnect your store with a new API key to restore your products and figures.",
    action: "Reconnect",
  },
};

export function getChariowNoticeMessage(status: Status, locale: string): NoticeMessage {
  return locale === "en" ? MESSAGES_EN[status] : MESSAGES_FR[status];
}

type StoreRow = { id: string; platform?: string; connection_status?: string; has_api_key?: boolean };

export function shouldShowExpiredChariowNotice(stores: StoreRow[]) {
  const chariowStores = stores.filter((store) => store.platform === "chariow");
  return chariowStores.length > 0 && !chariowStores.some((store) => store.connection_status === "connected" && store.has_api_key === true);
}

function clearStatusCookie() {
  document.cookie = `${STATUS_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

function readStatus(): Status | null {
  const raw = document.cookie.split("; ").find((part) => part.startsWith(`${STATUS_COOKIE}=`));
  const value = raw?.split("=")[1];
  return value === "unavailable" || value === "refused" || value === "expired" ? value : null;
}

// Bandeau affiché quand /api/analytics ou /connect signale que Chariow est indisponible,
// qu'une autorisation a été refusée ou que la connexion a expiré.
export default function ChariowStatusNotice() {
  const { locale, t } = useI18n();
  const w = (key: string) => t(`workspaceExtra.${key}`);
  const en = locale === "en";
  const [status, setStatus] = useState<Status | null>(null);
  const [dismissed, setDismissed] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [flowStoreId, setFlowStoreId] = useState<string | null | false>(false);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const nextStatus = readStatus();
      if (nextStatus !== "expired") {
        if (alive) setStatus(nextStatus);
        return;
      }
      try {
        const response = await fetch("/api/stores", { cache: "no-store" });
        if (!response.ok) { if (alive) setStatus(null); return; }
        const result = await response.json().catch(() => ({}));
        const stores: StoreRow[] = Array.isArray(result?.stores) ? result.stores : [];
        if (!shouldShowExpiredChariowNotice(stores)) {
          clearStatusCookie();
          if (alive) setStatus(null);
          return;
        }
        if (alive) setStatus("expired");
      } catch {
        // Une alerte d’expiration issue d’un cookie ancien n’est pas montrée si l’état
        // actuel du compte ne peut pas être vérifié. Le prochain focus relancera le contrôle.
        if (alive) setStatus(null);
      }
    };
    void check();
    const onFocus = () => { void check(); };
    const timer = window.setInterval(() => { void check(); }, 30_000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  // Le message peut réapparaître à la prochaine panne une fois que Chariow a répondu à nouveau.
  useEffect(() => {
    if (!status) {
      setDismissed(null);
      setInfo(null);
    }
  }, [status]);

  // « Réessayer » teste vraiment Chariow :
  //  - il répond et les données arrivent  -> on recharge la page pour les afficher ;
  //  - il ne répond toujours pas          -> on le dit, sans relancer une connexion vouée à l'échec ;
  //  - connexion expirée / absente        -> on ouvre le nouveau parcours par clé API.
  async function retry() {
    setBusy(true);
    setInfo(null);
    try {
      const ping = await fetch("/api/analytics", { cache: "no-store" });
      if (ping.ok) {
        window.location.reload();
        return;
      }
      if (ping.status === 502 || ping.status === 503) {
        setInfo(en ? "Chariow cannot be reached right now. Try again in a few minutes." : "Chariow est injoignable. Réessaie dans quelques minutes.");
        return;
      }
      const storesResponse = await fetch("/api/stores", { cache: "no-store" });
      const storesData = storesResponse.ok ? await storesResponse.json().catch(() => ({})) : {};
      const stores: StoreRow[] = Array.isArray(storesData.stores) ? storesData.stores : [];
      const chariowStores = stores.filter((store) => store.platform === "chariow");
      const target = chariowStores.find((store) => store.connection_status !== "connected" || store.has_api_key !== true) ?? chariowStores[0];
      setFlowStoreId(target?.id ?? null);
    } catch {
      setInfo(en ? "Unable to reach the server. Check your internet connection." : "Impossible de joindre le serveur. Vérifie ta connexion internet.");
    } finally {
      setBusy(false);
    }
  }

  if (!status || dismissed === status) return null;
  const message = getChariowNoticeMessage(status, locale);

  return (
    <>
    <div
      role="alert"
      style={{
        position: "fixed",
        left: 12,
        right: 12,
        bottom: 84,
        maxWidth: 520,
        margin: "0 auto",
        zIndex: 60,
        background: "#fff7ed",
        color: "#7c2d12",
        border: "1px solid #fdba74",
        borderRadius: 12,
        padding: "12px 14px",
        boxShadow: "0 8px 24px rgba(0,0,0,.15)",
        fontSize: 13,
        lineHeight: 1.45,
      }}
    >
      <strong style={{ display: "block", marginBottom: 4 }}>{message.title}</strong>
      <span>{info ?? message.text}</span>
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button
          type="button"
          onClick={() => void retry()}
          disabled={busy}
          style={{ background: "#7c2d12", color: "#fff", border: 0, borderRadius: 8, padding: "6px 12px", fontSize: 12, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}
        >
          {busy ? (en ? "Checking…" : "Vérification…") : message.action}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(status)}
          style={{ background: "transparent", color: "#7c2d12", border: "1px solid #fdba74", borderRadius: 8, padding: "6px 12px", fontSize: 12, cursor: "pointer" }}
        >
          {en ? w("close") : "Fermer"}
        </button>
      </div>
    </div>
    {flowStoreId !== false && <ChariowApiKeyFlow
      storeId={flowStoreId}
      onCancel={() => setFlowStoreId(false)}
      onConnected={() => { setFlowStoreId(false); clearStatusCookie(); window.location.reload(); }}
    />}
    </>
  );
}
