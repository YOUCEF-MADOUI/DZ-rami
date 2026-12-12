'use client';
import { useState, type ReactNode } from 'react';
import { showSuite } from '@/game/ui/prefs';

/**
 * Small column beside the table (1.4.0): Menu, scores and the current SUITE
 * (hidden by the "Afficher la SUITE" setting). `extra` holds the online
 * buttons (leave the table) and situational notices.
 */
export default function GameSideColumn({ onMenu, onStats, suite, info, extra, players }: {
  onMenu: () => void;
  /** 1.8.1: the 👥 players button (phones), right after Menu. */
  players?: ReactNode;
  onStats: () => void;
  suite: number;
  /** The ⓘ button (1.4.1). */
  info?: ReactNode;
  extra?: ReactNode;
}) {
  const [visible] = useState(showSuite);
  return (
    <div data-game-side className="game-side flex flex-col items-stretch gap-1.5">
      <button data-side-menu onClick={onMenu} className="side-btn rounded-lg bg-slate-800/95 px-2 py-1.5 text-sm font-bold text-amber-400" aria-label="Menu">← <span className="side-label">Menu</span></button>
      {players}
      <button data-side-stats onClick={onStats} aria-label="Scores" className="side-btn rounded-lg bg-slate-800/95 px-2 py-1.5 text-base">📊</button>
      {visible && (
        <div data-side-suite className="rounded-lg bg-slate-900/80 px-2 py-1 text-center text-[11px] text-slate-300 tabular-nums">
          SUITE <b className="text-amber-400">{suite}</b>
        </div>
      )}
      {info}
      {extra}
    </div>
  );
}
