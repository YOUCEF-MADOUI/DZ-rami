'use client';
import type { ReactNode } from 'react';

export interface TopBarItems {
  vierge: number;
  suite: number;
  total: number;
  round: number;
  stock: number;
  /** Undefined for a spectator (no seat). */
  opened?: boolean;
  score?: number;
  scoreLabel?: string;
  /** Combinations detected in the hand. */
  combos?: number;
  /** Who holds the device, e.g. "Vous · SUD" (pass-and-play shows each player). */
  who?: string;
}

const Sep = () => <span aria-hidden="true" className="text-slate-600"> · </span>;

/**
 * The single bar at the top of the game screen (local and online): Menu on
 * the left, scores on the right, the game values on one line in between.
 * `extra` adds buttons next to 📊; `children` are situational notices under it.
 */
export default function GameTopBar({ onMenu, onStats, items, extra, children }: {
  onMenu: () => void;
  onStats: () => void;
  items: TopBarItems;
  extra?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div data-game-top-bar className="game-top flex-shrink-0">
      <div className="game-top-bar flex items-center gap-2 rounded-lg bg-slate-800/95 px-2 py-1">
        <button data-top-menu onClick={onMenu} className="flex-shrink-0 text-sm font-bold text-amber-400">← Menu</button>
        <div className="game-top-values min-w-0 flex-1 overflow-hidden whitespace-nowrap text-center text-[11px] text-slate-400 tabular-nums">
          {items.who && <><span className="text-slate-200">{items.who}</span><Sep /></>}
          <span>VIERGE : <b className="text-emerald-300">{items.vierge}</b></span><Sep />
          <span>SUITE : <b className="text-amber-400">{items.suite}</b></span><Sep />
          <span>TOTAL : <b className="text-amber-400">{items.total}</b></span><Sep />
          <span>M{items.round} · Pioche <b className="text-amber-400">{items.stock}</b></span>
          {items.opened !== undefined && <><Sep /><span>{items.opened ? '✅ Ouvert' : '⏳ Non ouvert'}</span></>}
          {items.score !== undefined && <><Sep /><span>{items.scoreLabel ?? 'Score'} <b className="text-slate-200">{items.score}</b></span></>}
          {!!items.combos && <><Sep /><span className="text-green-400">{items.combos} comb.</span></>}
        </div>
        {extra}
        <button data-top-stats onClick={onStats} aria-label="Scores" className="flex-shrink-0 text-sm font-bold text-amber-400">📊</button>
      </div>
      {children}
    </div>
  );
}
