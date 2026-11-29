'use client';
import { useEffect, useState } from 'react';
import { adPlatform, housePromo } from '@/game/ads/config';

/** Full-screen "Publicité" break; "Continuer" appears once the delay is over. */
export default function AdInterstitial({ delayMs, onClose }: { delayMs: number; onClose: () => void }) {
  const [left, setLeft] = useState(Math.ceil(delayMs / 1000));
  const [ready, setReady] = useState(delayMs <= 0);
  useEffect(() => {
    if (delayMs <= 0) return;
    const started = Date.now();
    const tick = window.setInterval(() => setLeft(Math.max(0, Math.ceil((delayMs - (Date.now() - started)) / 1000))), 250);
    const done = window.setTimeout(() => setReady(true), delayMs);
    return () => { window.clearInterval(tick); window.clearTimeout(done); };
  }, [delayMs]);
  const promo = housePromo(adPlatform());
  return (
    <div role="dialog" aria-modal="true" aria-label="Publicité" data-ad-interstitial
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-5 bg-slate-950/95 p-6 text-center">
      <span className="rounded bg-slate-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-slate-200">Publicité</span>
      <div className="flex max-w-sm flex-col items-center gap-3 rounded-2xl border-2 border-amber-700/60 bg-[#1a5c2e] px-6 py-8 shadow-2xl">
        <span className="text-4xl" aria-hidden="true">🃏</span>
        <p className="text-2xl font-bold text-amber-300">{promo.title}</p>
        <p className="font-mono text-lg text-white">{promo.url}</p>
      </div>
      {ready
        ? <button onClick={onClose} className="btn-primary px-8 py-3 text-base">Continuer ▶</button>
        : <p className="text-sm text-slate-400" aria-live="polite">Continuer dans {left} s…</p>}
    </div>
  );
}
