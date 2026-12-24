'use client';
import { useState } from 'react';
import type { VoiceMesh } from '@/game/voice/mesh';

type MeshControls = Pick<VoiceMesh, 'muteOthers' | 'othersMuted'>;

/**
 * Online voice, beside the magnifier: 🔊/🔇 mutes the other players on this
 * device, plus one notice naming the players no link reaches. The microphone and
 * the camera are in the side column (MediaButton, 1.8.2).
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
      {unavailable.length > 0 && (
        <p data-voice-unavailable className="max-w-[12rem] rounded bg-slate-900/90 px-2 py-0.5 text-[10px] text-slate-300">
          📡 Pas de liaison voix avec {unavailable.join(', ')} · nouvel essai automatique
        </p>
      )}
    </div>
  );
}

/** 1.8.1: in the window behind a player's name — mute only this player, on this device. */
export function PlayerVoiceToggle({ mesh, playerId, name }: {
  mesh: Pick<VoiceMesh, 'mutePlayer' | 'playerMuted'>;
  playerId: string;
  name: string;
}) {
  const [muted, setMuted] = useState(() => mesh.playerMuted(playerId));
  return (
    <button
      type="button"
      data-player-voice={playerId}
      aria-pressed={muted}
      onClick={() => { const next = !muted; mesh.mutePlayer(playerId, next); setMuted(next); }}
      className="btn-secondary mb-3 flex items-center gap-2 text-sm">
      <span aria-hidden="true">{muted ? '🔊' : '🔇'}</span>
      {muted ? `Réactiver la voix de ${name}` : `Couper la voix de ${name}`}
    </button>
  );
}
