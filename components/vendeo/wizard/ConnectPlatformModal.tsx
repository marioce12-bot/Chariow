"use client";

import { useEffect } from "react";
import { Link2, X } from "lucide-react";

type Props = {
  platformName: string;
  en: boolean;
  onConnect: () => void;
  onClose: () => void;
};

/** Pop-up affichée au lancement d'une pub quand le réseau choisi n'est pas connecté. */
export function ConnectPlatformModal({ platformName, en, onConnect, onClose }: Props) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={onClose} data-testid="connect-platform-modal">
      <section role="dialog" aria-modal="true" aria-labelledby="connect-platform-title" className="relative w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <button type="button" aria-label={en ? "Close" : "Fermer"} onClick={onClose} className="absolute right-3 top-3 rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
          <X size={18} aria-hidden="true" />
        </button>
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#4F46E5]"><Link2 size={26} aria-hidden="true" /></span>
        <h2 id="connect-platform-title" className="text-lg font-bold text-gray-900">{en ? `Connect ${platformName} to launch your ad` : `Connecte ${platformName} pour lancer ta pub`}</h2>
        <p className="mt-2 text-sm text-gray-600">{en ? `No ${platformName} account is connected yet. Connect it now: you will be redirected, then you can come back to continue your campaign.` : `Aucun compte ${platformName} n’est encore connecté. Connecte-le maintenant : tu seras redirigé, puis tu pourras revenir continuer ta campagne.`}</p>
        <button type="button" onClick={onConnect} data-testid="connect-platform-button" className="mt-5 w-full rounded-xl bg-[#4F46E5] px-4 py-3 text-sm font-bold text-white hover:bg-[#4338CA]">{en ? `Connect ${platformName}` : `Connecter ${platformName}`}</button>
        <button type="button" onClick={onClose} className="mt-2 w-full rounded-xl px-4 py-2 text-xs font-semibold text-gray-500 hover:text-gray-800">{en ? "Not now" : "Plus tard"}</button>
      </section>
    </div>
  );
}
