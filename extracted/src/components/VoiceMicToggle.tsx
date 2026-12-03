'use client';
import type { VoiceMesh } from '@/game/voice/mesh';
import { useMediaToggle } from './useMediaToggle';

/**
 * 🎤 in the top bar (1.4.1): one tap opens the microphone (🔴), another tap
 * closes it. It closes by itself when the app goes to the background or the
 * player leaves the table. The microphone is only requested on the first tap.
 */
export default function VoiceMicToggle({ mesh }: { mesh: Pick<VoiceMesh, 'talk'> }) {
  const { on, denied, help, toggle } = useMediaToggle(next => mesh.talk(next));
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
