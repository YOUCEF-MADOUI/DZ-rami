'use client';
import { useEffect, useRef, useState } from 'react';
import type { VoiceMesh } from '@/game/voice/mesh';
import { useMediaToggle } from './useMediaToggle';

/**
 * 1.8.2: one button for the microphone and the camera. It opens a small menu
 * with « Activer le son » and « Activer la caméra ». Both are off by default
 * and turn off by themselves in the background or when leaving the table
 * (the switches live here, not in the menu: closing the menu changes nothing).
 * Nothing is recorded: sound and video go straight to the other players.
 */
export default function MediaButton({ mesh }: { mesh: Pick<VoiceMesh, 'talk' | 'camera'> }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const mic = useMediaToggle(next => mesh.talk(next));
  const camera = useMediaToggle(next => mesh.camera(next));
  const live = mic.on || camera.on;

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const row = (on: boolean) =>
    `flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-bold ${on ? 'bg-red-700 text-white' : 'bg-slate-800 text-slate-100'}`;
  return (
    <div ref={box} className="media-button relative">
      <button
        data-media
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-label={`Son et caméra (${mic.on ? 'son activé' : 'son coupé'}, ${camera.on ? 'caméra activée' : 'caméra coupée'})`}
        className={`side-btn w-full whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-bold ${live ? 'bg-red-700 text-white ring-2 ring-red-400' : 'bg-slate-800/95 text-amber-300'}`}>
        {live ? `🔴${mic.on ? '🎤' : ''}${camera.on ? '📷' : ''}` : '🎤📷'}
      </button>
      {open && (
        <div data-media-menu role="group" aria-label="Son et caméra" className="info-panel space-y-2">
          <button data-voice-mic onClick={() => void mic.toggle()} aria-pressed={mic.on} className={row(mic.on)}>
            <span aria-hidden="true">{mic.denied ? '🎤🚫' : '🎤'}</span>{mic.on ? 'Couper le son' : 'Activer le son'}
          </button>
          {mic.help && mic.denied && (
            <p role="note">Le micro est refusé. Autorise-le pour DZ-rami dans les réglages Android (Applications → DZ-rami → Autorisations → Micro).</p>
          )}
          <button data-camera onClick={() => void camera.toggle()} aria-pressed={camera.on} className={row(camera.on)}>
            <span aria-hidden="true">{camera.denied ? '📷🚫' : '📷'}</span>{camera.on ? 'Couper la caméra' : 'Activer la caméra'}
          </button>
          {camera.help && camera.denied && (
            <p role="note">La caméra est refusée. Autorise-la pour DZ-rami dans les réglages Android (Applications → DZ-rami → Autorisations → Caméra).</p>
          )}
        </div>
      )}
    </div>
  );
}
