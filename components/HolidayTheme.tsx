"use client";

import { useEffect, useRef, useState } from "react";

const STORAGE_KEY = "vendeo-holiday";
const CHANGE_EVENT = "vendeo-holiday-change";

/** Vrai quand le thème de Noël est actif (réglage admin) : permet d'adapter les textes. */
export function useHolidayActive(): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const sync = () => setActive(document.documentElement.hasAttribute("data-holiday"));
    sync();
    window.addEventListener(CHANGE_EVENT, sync);
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, []);
  return active;
}

function setEnabled(enabled: boolean) {
  document.documentElement.toggleAttribute("data-holiday", enabled);
  if (enabled) document.documentElement.setAttribute("data-holiday", "christmas");
  try { localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0"); } catch { /* stockage facultatif */ }
  window.dispatchEvent(new window.Event(CHANGE_EVENT));
}

type Flake = { x: number; y: number; r: number; speed: number; drift: number; phase: number; alpha: number };

/** Flocons discrets : peu nombreux, petits, translucides, sans interaction avec la page. */
function startSnow(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return () => {};
  let width = 0, height = 0, frame = 0, last = 0;
  let flakes: Flake[] = [];
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth; height = window.innerHeight;
    canvas.width = width * dpr; canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = width < 700 ? 18 : 34;
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * width, y: Math.random() * height, r: 1.4 + Math.random() * 2.4,
      speed: 18 + Math.random() * 26, drift: 8 + Math.random() * 14, phase: Math.random() * Math.PI * 2, alpha: 0.45 + Math.random() * 0.4,
    }));
  };
  const tick = (time: number) => {
    frame = requestAnimationFrame(tick);
    if (document.hidden) { last = time; return; }
    const dt = Math.min((time - last) / 1000 || 0, 0.1); last = time;
    ctx.clearRect(0, 0, width, height);
    for (const f of flakes) {
      f.y += f.speed * dt; f.phase += dt * 0.9;
      const x = f.x + Math.sin(f.phase) * f.drift;
      if (f.y - f.r > height) { f.y = -f.r; f.x = Math.random() * width; }
      ctx.beginPath();
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${f.alpha})`;
      ctx.shadowColor = "rgba(110,135,175,0.55)"; ctx.shadowBlur = 3;
      ctx.fill();
    }
  };
  resize();
  window.addEventListener("resize", resize);
  frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", resize); ctx.clearRect(0, 0, width, height); };
}

export function HolidayTheme() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let alive = true;
    const apply = (enabled: boolean) => {
      setEnabled(enabled);
      stopRef.current?.(); stopRef.current = null;
      if (enabled && canvasRef.current) stopRef.current = startSnow(canvasRef.current);
    };
    const refresh = async () => {
      try {
        const response = await fetch("/api/holiday-theme", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        if (alive && typeof payload?.enabled === "boolean") apply(payload.enabled);
      } catch { /* on garde l'état courant */ }
    };
    let cachedOn = false;
    try { cachedOn = localStorage.getItem(STORAGE_KEY) === "1"; } catch { /* ignoré */ }
    if (cachedOn) apply(true);
    void refresh();
    const interval = window.setInterval(() => void refresh(), 5 * 60_000);
    window.addEventListener("focus", refresh);
    return () => { alive = false; window.clearInterval(interval); window.removeEventListener("focus", refresh); stopRef.current?.(); };
  }, []);

  return <canvas ref={canvasRef} className="holiday-snow" aria-hidden="true" />;
}
