/**
 * 1.7.0: labels of the turn-ending buttons, shared by the local and online screens.
 * - The discard button says « 🏁 RS » when the selected card is the last one
 *   (« 🃏 RJ » for a last Joker, discarded face up).
 * - The separate RJ button only shows for a player who has opened, or who opens
 *   this very turn and goes out with the Joker.
 */
export function discardButtonLabel(input: { handCount: number; selectedIsJoker: boolean }): string {
  if (input.handCount !== 1) return '🗑️ Défausser';
  return input.selectedIsJoker ? '🃏 RJ' : '🏁 RS';
}

export function showRjButton(input: { opened: boolean; hasDraft: boolean; handCount: number; selectedIsJoker: boolean }): boolean {
  if (!input.selectedIsJoker) return false;
  if (input.opened) return true;
  return input.hasDraft && input.handCount === 1;
}
