'use client';
import type { ReactNode } from 'react';

/**
 * Enlarged view of every combination on the table (1.4.0). It replaces only
 * the table area: the hand and its buttons stay usable underneath, and the
 * combinations keep their normal handlers (same rules, same messages).
 */
export default function TableZoom({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div data-table-zoom role="region" aria-label="Combinaisons sur la table"
      className="table-zoom absolute inset-1 z-30 flex flex-col overflow-hidden rounded-2xl border-2 border-amber-700/60 bg-[#14472a]">
      <div className="flex items-center justify-between gap-2 border-b border-amber-900/50 px-3 py-1.5">
        <h3 className="text-sm font-bold text-amber-300">Combinaisons sur la table</h3>
        <button onClick={onClose} className="btn-secondary px-3 py-1 text-xs">✕ Réduire</button>
      </div>
      <div className="table-zoom-body min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">{children}</div>
    </div>
  );
}

/** The single magnifier button that opens / closes the enlarged view. */
export function TableZoomToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button data-table-zoom-toggle onClick={onToggle} aria-pressed={open}
      aria-label={open ? 'Réduire les combinaisons' : 'Agrandir les combinaisons'}
      className="corner-tool flex h-11 w-11 items-center justify-center rounded-full border border-amber-700/60 bg-slate-900/90 text-xl">
      🔍
    </button>
  );
}
