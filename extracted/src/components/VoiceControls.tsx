'use client';
import { useRef, useState } from 'react';
import type { VoiceMesh } from '@/game/voice/mesh';

type MeshControls = Pick<VoiceMesh, 'talk' | 'muteOthers' | 'othersMuted'>;

/**
 * Online voice (1.4.0): hold "🎤 Parler" to talk, release to stop; 🔊/🔇
 * mutes the other players on this device. The microphone is only requested
 * on the first press.
 */
export default function VoiceControls({ mesh, unavailable }: { mesh: MeshControls; unavailable: string[] }) {
  const [talking, setTalking] = useState(false);
  const [denied, setDenied] = useState(false);
  const [muted, setMuted] = useState(() => mesh.othersMuted());
  const [help, setHelp] = useState(false);
  const holding = useRef(false);

  const start = async () => {
    if (denied) {
      setHelp(h => !h);
      return;
    }
    holding.current = true;
    const result = await mesh.talk(true);
    if (result === 'denied') {
      holding.current = false;
      setDenied(true);
      setHelp(true);
      return;
    }
    // Released while the microphone was opening: stop at once.
    if (!holding.current) {
      void mesh.talk(false);
      return;
    }
    setTalking(true);
  };
  const stop = () => {
    if (!holding.current) return;
    holding.current = false;
    setTalking(false);
    void mesh.talk(false);
  };

  return (
    <div data-voice className="voice-controls flex flex-col items-center gap-1.5">
      <button
        data-voice-mute
        onClick={() => { const next = !muted; mesh.muteOthers(next); setMuted(next); }}
        aria-pressed={muted}
        aria-label={muted ? 'Rétablir la voix des autres' : 'Couper la voix des autres'}
        className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-600 bg-slate-900/90 text-base">
        {muted ? '🔇' : '🔊'}
      </button>
      <button
        data-voice-talk
        onPointerDown={() => void start()}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={e => e.preventDefault()}
        aria-label="Maintenir pour parler"
        className={`flex min-h-11 min-w-11 select-none items-center justify-center gap-1 rounded-full border px-2 text-sm font-bold ${talking ? 'border-red-400 bg-red-700 text-white' : denied ? 'border-slate-600 bg-slate-800 text-slate-300' : 'border-amber-700/60 bg-slate-900/90 text-amber-300'}`}
        style={{ touchAction: 'none' }}>
        {talking ? '🔴' : denied ? '🎤🚫' : <><span aria-hidden="true">🎤</span><span className="voice-label">Parler</span></>}
      </button>
      {help && denied && (
        <p role="note" className="max-w-[12rem] rounded bg-slate-900/95 p-2 text-[11px] text-slate-200">
          Le micro est refusé. Autorise-le pour DZ-rami dans les réglages Android (Applications → DZ-rami → Autorisations → Micro).
        </p>
      )}
      {unavailable.map(name => (
        <p key={name} className="max-w-[12rem] rounded bg-slate-900/90 px-2 py-0.5 text-[10px] text-slate-300">Voix indisponible avec {name}</p>
      ))}
    </div>
  );
}
