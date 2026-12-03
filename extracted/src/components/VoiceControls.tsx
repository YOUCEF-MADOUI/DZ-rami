'use client';
import { useState } from 'react';
import type { VoiceMesh } from '@/game/voice/mesh';

type MeshControls = Pick<VoiceMesh, 'muteOthers' | 'othersMuted'>;

/**
 * Online voice, beside the magnifier: 🔊/🔇 mutes the other players on this
 * device, plus the "Voix indisponible avec …" notices. The 🎤 toggle lives in
 * the top bar (VoiceMicToggle, 1.4.1).
 */
export default function VoiceControls({ mesh, unavailable }: { mesh: MeshControls; unavailable: string[] }) {
  const [muted, setMuted] = useState(() => mesh.othersMuted());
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
      {unavailable.map(name => (
        <p key={name} className="max-w-[12rem] rounded bg-slate-900/90 px-2 py-0.5 text-[10px] text-slate-300">Voix indisponible avec {name}</p>
      ))}
    </div>
  );
}
