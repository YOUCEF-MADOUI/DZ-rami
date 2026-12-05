import { describe, expect, it } from 'vitest';
import { discardButtonLabel, showRjButton } from '../ui/discard-buttons';

describe('discard buttons (1.7.0)', () => {
  it('last card selected shows 🏁 RS', () => {
    expect(discardButtonLabel({ handCount: 1, selectedIsJoker: false })).toBe('🏁 RS');
    expect(discardButtonLabel({ handCount: 1, selectedIsJoker: true })).toBe('🃏 RJ');
    expect(discardButtonLabel({ handCount: 5, selectedIsJoker: false })).toBe('🗑️ Défausser');
    expect(discardButtonLabel({ handCount: 5, selectedIsJoker: true })).toBe('🗑️ Défausser');
  });

  it('RJ hidden while not opened, shown once opened', () => {
    expect(showRjButton({ opened: false, hasDraft: false, handCount: 4, selectedIsJoker: true })).toBe(false);
    expect(showRjButton({ opened: true, hasDraft: false, handCount: 4, selectedIsJoker: true })).toBe(true);
    expect(showRjButton({ opened: true, hasDraft: false, handCount: 4, selectedIsJoker: false })).toBe(false);
    // Opening this very turn and going out with the Joker: RJ is offered.
    expect(showRjButton({ opened: false, hasDraft: true, handCount: 1, selectedIsJoker: true })).toBe(true);
    expect(showRjButton({ opened: false, hasDraft: true, handCount: 3, selectedIsJoker: true })).toBe(false);
  });
});
