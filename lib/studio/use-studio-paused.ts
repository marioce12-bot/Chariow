"use client";

import { useEffect, useState } from "react";

let known: boolean | null = null;

/** État de pause du Studio (réglage admin). Vrai tant qu'il n'est pas connu : on ne laisse rien lancer à l'aveugle. */
export function useStudioPaused(): boolean {
  const [paused, setPaused] = useState<boolean>(known ?? true);
  useEffect(() => {
    let alive = true;
    void fetch("/api/studio/availability", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => { if (alive && typeof data?.paused === "boolean") { known = data.paused; setPaused(data.paused); } })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return paused;
}
