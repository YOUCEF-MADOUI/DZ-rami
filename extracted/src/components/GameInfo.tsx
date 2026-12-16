'use client';
import { useState } from 'react';
import type { GameConfig } from '@/game/core/types';
import RoomRulesSummary from './online/RoomRulesSummary';

/** ⓘ button of the side column (1.8.2): the rules of this table, nothing else. */
export default function GameInfo({ config, faultDecision }: { config: GameConfig; faultDecision?: 'game' | 'vote' }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(o => !o);
  return (
    <div className="game-info relative">
      <button
        data-game-info
        onClick={toggle}
        aria-label="Règles de la table"
        aria-expanded={open}
        className="side-btn w-full rounded-lg bg-slate-800/95 px-2 py-1.5 text-sm font-bold text-sky-300">
        ⓘ
      </button>
      {open && (
        <div data-info-panel role="dialog" aria-label="Règles de la table" className="info-panel">
          <p className="mb-1 font-bold text-sky-300">Règles de la table</p>
          <RoomRulesSummary config={config} faultDecision={faultDecision} />
          <button onClick={toggle} className="btn-secondary mt-2 w-full py-1 text-xs">Fermer</button>
        </div>
      )}
    </div>
  );
}
