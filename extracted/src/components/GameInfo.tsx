'use client';
import { useState } from 'react';
import { GAME_TIPS } from '@/game/ui/hints';

/**
 * ⓘ button of the top bar (1.4.1): the situation of the moment first, then
 * details (online connection), then general tips. It pulses when a new
 * situation message appears, until it is opened.
 */
export default function GameInfo({ situation, details = [] }: { situation: string[]; details?: string[] }) {
  const [open, setOpen] = useState(false);
  const key = situation.join('\n');
  const [seen, setSeen] = useState('');
  const fresh = !open && key !== '' && key !== seen;

  const toggle = () => {
    setOpen(o => !o);
    setSeen(key);
  };

  return (
    <div className="game-info relative">
      <button
        data-game-info
        data-info-new={fresh ? 'true' : 'false'}
        onClick={toggle}
        aria-label="Infos et astuces"
        aria-expanded={open}
        className={`side-btn w-full rounded-lg bg-slate-800/95 px-2 py-1.5 text-sm font-bold text-sky-300 ${fresh ? 'info-pulse' : ''}`}>
        ⓘ
      </button>
      {open && (
        <div data-info-panel role="dialog" aria-label="Infos et astuces" className="info-panel">
          {situation.length > 0 && (
            <ul className="mb-2 space-y-1">
              {situation.map(s => <li key={s} className="font-bold text-amber-300">{s}</li>)}
            </ul>
          )}
          {details.length > 0 && (
            <ul className="mb-2 space-y-0.5 text-slate-300">
              {details.map(d => <li key={d}>{d}</li>)}
            </ul>
          )}
          <p className="mb-1 font-bold text-sky-300">Astuces</p>
          <ul className="list-disc space-y-1 pl-4 text-slate-200">
            {GAME_TIPS.map(t => <li key={t}>{t}</li>)}
          </ul>
          <button onClick={toggle} className="btn-secondary mt-2 w-full py-1 text-xs">Fermer</button>
        </div>
      )}
    </div>
  );
}
