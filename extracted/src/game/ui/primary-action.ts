/**
 * The main button on the right of the hand (1.4.1): always visible, always at
 * the same place. Before drawing it is Piocher; after a CHOP, while no card
 * is selected, it is Annuler CHOP; otherwise Défausser. Display only: the
 * actions and their conditions are the engine's.
 */
export type PrimaryAction = 'draw' | 'cancelChop' | 'discard';

export function primaryAction(i: {
  mine: boolean;
  phase: string;
  canCancelChop: boolean;
  selectedCount: number;
}): PrimaryAction | null {
  if (!i.mine) return null;
  if (i.phase === 'must_draw') return 'draw';
  if (i.phase !== 'playing') return null;
  if (i.canCancelChop && i.selectedCount === 0) return 'cancelChop';
  return 'discard';
}
