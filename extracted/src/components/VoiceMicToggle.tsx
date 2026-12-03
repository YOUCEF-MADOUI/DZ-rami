'use client';
import { useEffect, useRef, useState } from 'react';
import type { VoiceMesh } from '@/game/voice/mesh';

/**
 * 🎤 in the top bar (1.4.1): one tap opens the microphone (🔴), another tap
 * closes it. It closes by itself when the app goes to the background or the
 * player leaves the table. The microphone is only requested on the first tap.
 */
export default function VoiceMicToggle({ mesh }: { mesh: Pick<VoiceMesh, 'talk'> }) {
  const [on, setOn] = useState(false);
  const [denied, setDenied] = useState(false);
  const [help, setHelp] = useState(false);
  const wanted = useRef(false);
  const meshRef = useRef(mesh);
  useEffect(() => {
    meshRef.current = mesh;
  });

  const close = () => {
    if (!wanted.current) return;
    wanted.current = false;
    setOn(false);
    void meshRef.current.talk(false);
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') close();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      close();
    };
  }, []);

  const toggle = async () => {
    if (denied) {
      setHelp(h => !h);
      return;
    }
    if (wanted.current) {
      close();
      return;
    }
    wanted.current = true;
    setOn(true);
    const result = await mesh.talk(true);
    // Closed (tap, background, left the table) while the mic was opening:
    // talk(false) was a no-op then, so release it now that it is open.
    if (result !== 'denied' && !wanted.current) {
      void meshRef.current.talk(false);
      return;
    }
    if (result === 'denied') {
      wanted.current = false;
      setOn(false);
      setDenied(true);
      setHelp(true);
    }
  };

  return (
    <div className="voice-mic relative">
      <button
        data-voice-mic
        onClick={() => void toggle()}
        aria-pressed={on}
        aria-label={on ? 'Couper mon micro' : 'Ouvrir mon micro'}
        className={`side-btn w-full rounded-lg px-2 py-1.5 text-sm font-bold ${on ? 'bg-red-700 text-white ring-2 ring-red-400' : denied ? 'bg-slate-800 text-slate-300' : 'bg-slate-800/95 text-amber-300'}`}>
        {on ? '🔴' : denied ? '🎤🚫' : '🎤'}
      </button>
      {help && denied && (
        <p role="note" className="info-panel">
          Le micro est refusé. Autorise-le pour DZ-rami dans les réglages Android (Applications → DZ-rami → Autorisations → Micro).
        </p>
      )}
    </div>
  );
}
