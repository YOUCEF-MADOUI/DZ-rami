import { MIN_LOCK_SIZE } from '../core/hand-groups';

/**
 * 1.8.1: « Verrouiller la sélection » freezes ONE combination. It is offered
 * only while the selection is a single one: not when it splits into several
 * combinations, nor when it spans locked combinations plus other cards.
 */
export function canLockSelection(selected: string[], lockedSets: string[][], placements: number): boolean {
  if (selected.length < MIN_LOCK_SIZE) return false;
  if (placements > 1) return false;
  const touched = lockedSets.filter(set => set.some(id => selected.includes(id)));
  if (touched.length > 1) return false;
  if (touched.length === 1 && selected.some(id => !touched[0].includes(id))) return false;
  return true;
}
