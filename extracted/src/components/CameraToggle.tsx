'use client';
import type { VoiceMesh } from '@/game/voice/mesh';
import { useMediaToggle } from './useMediaToggle';

/**
 * 📷 next to 🎤 (1.5.0): off by default, one tap turns the camera on (🔴📷),
 * another turns it off; off by itself in the background or when leaving.
 * Nothing is recorded: the small video goes straight to the other players.
 */
export default function CameraToggle({ mesh }: { mesh: Pick<VoiceMesh, 'camera'> }) {
  const { on, denied, help, toggle } = useMediaToggle(next => mesh.camera(next));
  return (
    <div className="voice-camera relative">
      <button
        data-camera
        onClick={() => void toggle()}
        aria-pressed={on}
        aria-label={on ? 'Couper ma caméra' : 'Allumer ma caméra'}
        className={`side-btn w-full rounded-lg px-2 py-1.5 text-sm font-bold ${on ? 'bg-red-700 text-white ring-2 ring-red-400' : denied ? 'bg-slate-800 text-slate-300' : 'bg-slate-800/95 text-amber-300'}`}>
        {on ? '🔴📷' : denied ? '📷🚫' : '📷'}
      </button>
      {help && denied && (
        <p role="note" className="info-panel">
          La caméra est refusée. Autorise-la pour DZ-rami dans les réglages Android (Applications → DZ-rami → Autorisations → Caméra).
        </p>
      )}
    </div>
  );
}
