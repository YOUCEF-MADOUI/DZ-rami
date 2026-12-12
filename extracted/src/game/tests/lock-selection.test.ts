// @vitest-environment node
// 1.8.1: « Verrouiller la sélection » locks ONE combination, never several.
import { describe, expect, it } from 'vitest';
import { canLockSelection } from '../ui/lock-selection';

const locked = [['a1', 'a2', 'a3'], ['b1', 'b2', 'b3']];

describe('canLockSelection (1.8.1)', () => {
  it('three loose cards forming one combination can be locked', () => {
    expect(canLockSelection(['x1', 'x2', 'x3'], [], 1)).toBe(true);
  });
  it('fewer than three cards: no', () => {
    expect(canLockSelection(['x1', 'x2'], [], 0)).toBe(false);
  });
  it('as soon as the selection holds two combinations: no', () => {
    expect(canLockSelection(['x1', 'x2', 'x3', 'y1', 'y2', 'y3'], [], 2)).toBe(false);
  });
  it('two locked combinations selected together: no', () => {
    expect(canLockSelection(['a1', 'a2', 'a3', 'b1', 'b2', 'b3'], locked, 0)).toBe(false);
  });
  it('a locked combination plus other cards: no', () => {
    expect(canLockSelection(['a1', 'a2', 'a3', 'x1', 'x2', 'x3'], locked, 0)).toBe(false);
  });
});
