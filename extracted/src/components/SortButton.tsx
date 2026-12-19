'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** How long the sort button must be held to lock / unlock the sort. */
export const SORT_LOCK_MS = 2000;

/** 1.8.5: a tap sorts once; held for 2 seconds it keeps the sort on (or lets it go). */
export default function SortButton({ locked, onSort, onToggleLock, className, children, ...data }: {
  locked: boolean; onSort: () => void; onToggleLock?: () => void; className: string; children: ReactNode; 'data-sort-rank'?: boolean;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const [holding, setHolding] = useState(false);
  const release = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <button type="button" {...data} className={`sort-button ${className}`} data-holding={holding || undefined}
      aria-label={locked ? 'Trier la main (tri verrouillé)' : 'Trier la main'} aria-pressed={locked}
      title={locked ? 'Tri verrouillé : appuyer 2 secondes pour déverrouiller' : 'Trier une fois ; appuyer 2 secondes pour garder le tri'}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        held.current = false;
        if (!onToggleLock) return;
        release();
        setHolding(true);
        timer.current = setTimeout(() => { held.current = true; release(); onToggleLock(); }, SORT_LOCK_MS);
      }}
      onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => { if (held.current) { held.current = false; return; } onSort(); }}>
      {children}
    </button>
  );
}
