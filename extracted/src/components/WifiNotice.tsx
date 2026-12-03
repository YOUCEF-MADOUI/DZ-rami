'use client';
import { useEffect, useState } from 'react';
import { isCellular } from '@/game/ui/network';

// Dismissed for the rest of this app session (lobby and table alike).
let dismissed = false;

/** 1.5.0: reminder shown on a mobile network (Android reports it). */
export default function WifiNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow(!dismissed && isCellular());
  }, []);
  if (!show) return null;
  return (
    <div data-wifi-notice role="note" className="wifi-notice flex items-start gap-2 rounded-lg border border-amber-700/60 bg-amber-950/90 px-3 py-2 text-xs text-amber-100">
      <span aria-hidden="true">📶</span>
      <p className="flex-1">Tu es en 4G : la voix et la caméra ne passeront probablement pas. Connecte-toi en Wi-Fi pour entendre et voir les autres joueurs. Le jeu, lui, marche.</p>
      <button onClick={() => { dismissed = true; setShow(false); }} aria-label="Fermer le rappel Wi-Fi" className="font-bold text-amber-300 px-1">✕</button>
    </div>
  );
}
