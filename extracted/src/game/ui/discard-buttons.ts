/**
 * 1.7.0: labels of the turn-ending buttons, shared by the local and online screens.
 * - The discard button says « 🏁 RS » when the selected card is the last one
 *   (« 🃏 RJ » for a last Joker, discarded face up).
 * - The separate RJ button (a Joker discarded face up) only shows for a player
 *   who has opened; for a last Joker the main button says RJ instead.
 */
export function discardButtonLabel(input: { handCount: number; selectedIsJoker: boolean }): string {
  if (input.handCount !== 1) return '🗑️ Défausser';
  return input.selectedIsJoker ? '🃏 RJ' : '🏁 RS';
}

export function showRjButton(input: { opened: boolean; hasDraft: boolean; handCount: number; selectedIsJoker: boolean }): boolean {
  // A last Joker: the main button already reads « 🃏 RJ », no second button.
  if (!input.selectedIsJoker || input.handCount === 1) return false;
  return input.opened;
}
