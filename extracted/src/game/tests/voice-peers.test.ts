// @vitest-environment node
// Who we open a voice connection with, and two layout regressions (review 1.4.0).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { voicePeerIds } from '../voice/peers';

const room = {
  viewerId: 'player-1',
  members: [
    { playerId: 'player-1', connected: true },
    { playerId: 'player-2', connected: true },
    { playerId: 'player-3', connected: false },
    { playerId: 'player-4', connected: true },
  ],
  leftSeats: [{ slot: 4, name: 'Karim' }],
};

describe('voicePeerIds', () => {
  it('keeps the other seated, connected players only', () => {
    expect(voicePeerIds(room)).toEqual(['player-2']);
  });
  it('is empty for a spectator', () => {
    expect(voicePeerIds(room, true)).toEqual([]);
  });
  it('keeps a player a robot replaces on timeout: he may still be there (review 1.5.0)', () => {
    const standIn = { ...room, leftSeats: [{ slot: 2, name: 'Bob', standIn: true }, { slot: 4, name: 'Karim' }] };
    expect(voicePeerIds(standIn)).toEqual(['player-2']);
  });
  it('never calls a robot (1.5.0)', () => {
    const withBot = { viewerId: 'player-0', members: [
      { playerId: 'player-0', connected: true },
      { playerId: 'player-1', connected: true, bot: { difficulty: 'easy' as const } },
      { playerId: 'player-2', connected: true },
    ] };
    expect(voicePeerIds(withBot)).toEqual(['player-2']);
  });
});

describe('game layout CSS', () => {
  const css = readFileSync('src/app/globals.css', 'utf8');
  it('never places an item in a grid area that does not exist', () => {
    expect(css).not.toMatch(/grid-area:\s*top\b/);
  });
  it('keeps the portrait side column out of the table (no absolute overlay)', () => {
    const base = /\.game-side\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(base).not.toMatch(/position:\s*absolute/);
  });
});
